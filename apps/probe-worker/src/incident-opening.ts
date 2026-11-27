import type { DatabaseClient } from "@pulsewatch/database";
import {
  advanceActiveIncidentHealth,
  advancePreIncidentHealth,
} from "./health-transition.js";

type Transaction = Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0];

interface RunIdentity {
  workspaceId: string;
  monitorId: string;
  generation: number;
  scheduledAt: Date;
}

interface EndpointObservation {
  outcome: "SUCCESS" | "FAILURE" | "SYSTEM_ERROR" | "SKIPPED" | "UNKNOWN";
  failureCategory:
    "ENDPOINT" | "BLOCKED_TARGET" | "WORKER" | "LOCAL_INFRASTRUCTURE" | null;
  completedAt: Date;
}

interface LockedState {
  health:
    | "PENDING"
    | "HEALTHY"
    | "SUSPECTED_FAILURE"
    | "DOWN"
    | "RECOVERING"
    | "UNKNOWN"
    | "PAUSED";
  lastObservedHealth: LockedState["health"] | null;
  failureStreak: number;
  recoveryStreak: number;
  activeIncidentId: string | null;
  failureThreshold: number;
  recoveryThreshold: number;
}

export async function applyEndpointResult(
  transaction: Transaction,
  run: RunIdentity,
  observation: EndpointObservation,
): Promise<boolean> {
  const states = await transaction.$queryRaw<LockedState[]>`
    SELECT
      state.health,
      state.last_observed_health AS "lastObservedHealth",
      state.failure_streak AS "failureStreak",
      state.recovery_streak AS "recoveryStreak",
      state.active_incident_id AS "activeIncidentId",
      monitor.failure_threshold AS "failureThreshold"
      , monitor.recovery_threshold AS "recoveryThreshold"
    FROM monitor_state AS state
    INNER JOIN monitors AS monitor ON monitor.id = state.monitor_id
    WHERE state.monitor_id = ${run.monitorId}::uuid
      AND monitor.workspace_id = ${run.workspaceId}::uuid
      AND monitor.generation = ${run.generation}
      AND (
        state.last_scheduled_at IS NULL
        OR state.last_scheduled_at < ${run.scheduledAt}
      )
    FOR UPDATE OF state
  `;
  const current = states[0];
  if (!current) return false;

  const monitoringUnknown =
    observation.outcome === "SYSTEM_ERROR" ||
    observation.outcome === "SKIPPED" ||
    observation.outcome === "UNKNOWN" ||
    (observation.outcome === "FAILURE" &&
      observation.failureCategory !== "ENDPOINT");
  if (monitoringUnknown) {
    if (current.activeIncidentId && current.recoveryStreak > 0) {
      await transaction.incident.update({
        where: { id: current.activeIncidentId },
        data: { recoveryStartedAt: null },
      });
    }
    await transaction.monitorState.update({
      where: { monitorId: run.monitorId },
      data: {
        health: "UNKNOWN",
        lastScheduledAt: run.scheduledAt,
        lastResultAt: observation.completedAt,
        failureStreak: 0,
        recoveryStreak: 0,
        version: { increment: 1 },
      },
    });
    return true;
  }
  const endpointOutcome =
    observation.outcome === "SUCCESS" ? "SUCCESS" : "FAILURE";

  if (current.activeIncidentId) {
    const next = advanceActiveIncidentHealth(
      current,
      endpointOutcome,
      current.recoveryThreshold,
    );
    await transaction.incident.update({
      where: { id: current.activeIncidentId },
      data:
        observation.outcome === "FAILURE"
          ? { recoveryStartedAt: null }
          : next.shouldResolveIncident
            ? {
                resolvedAt: observation.completedAt,
                ...(current.recoveryStreak === 0
                  ? { recoveryStartedAt: observation.completedAt }
                  : {}),
              }
            : current.recoveryStreak === 0
              ? { recoveryStartedAt: observation.completedAt }
              : {},
    });
    await transaction.monitorState.update({
      where: { monitorId: run.monitorId },
      data: {
        health: next.health,
        lastObservedHealth: next.lastObservedHealth,
        lastScheduledAt: run.scheduledAt,
        lastResultAt: observation.completedAt,
        failureStreak: next.failureStreak,
        recoveryStreak: next.recoveryStreak,
        ...(next.shouldResolveIncident ? { activeIncidentId: null } : {}),
        version: { increment: 1 },
      },
    });
    return true;
  }

  const next = advancePreIncidentHealth(
    current,
    endpointOutcome,
    current.failureThreshold,
  );
  let activeIncidentId: string | null = null;
  let health = next.health;
  let lastObservedHealth = next.lastObservedHealth;
  if (next.shouldOpenIncident) {
    const failures = await transaction.checkResult.findMany({
      where: {
        monitorId: run.monitorId,
        outcome: "FAILURE",
        failureCategory: "ENDPOINT",
        run: { generation: run.generation },
      },
      orderBy: [{ scheduledAt: "desc" }, { id: "desc" }],
      take: next.failureStreak,
      select: { completedAt: true },
    });
    const observedStartAt = failures.at(-1)?.completedAt;
    if (!observedStartAt || failures.length !== next.failureStreak) {
      throw new Error("INCOMPLETE_FAILURE_STREAK");
    }
    const incident = await transaction.incident.create({
      data: {
        workspaceId: run.workspaceId,
        monitorId: run.monitorId,
        observedStartAt,
        detectedAt: observation.completedAt,
      },
      select: { id: true },
    });
    activeIncidentId = incident.id;
    health = "DOWN";
    lastObservedHealth = "DOWN";
  }

  await transaction.monitorState.update({
    where: { monitorId: run.monitorId },
    data: {
      health,
      lastObservedHealth,
      lastScheduledAt: run.scheduledAt,
      lastResultAt: observation.completedAt,
      failureStreak: next.failureStreak,
      recoveryStreak: 0,
      ...(activeIncidentId ? { activeIncidentId } : {}),
      version: { increment: 1 },
    },
  });
  return true;
}
