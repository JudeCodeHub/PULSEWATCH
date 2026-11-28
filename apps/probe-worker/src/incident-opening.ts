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
  monitorName: string;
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
  lastScheduledAt: Date | null;
}

async function appendIncidentEvent(
  transaction: Transaction,
  incidentId: string,
  type: "OPENED" | "RECOVERY_STARTED" | "RESOLVED",
  createdAt: Date,
) {
  const latest = await transaction.incidentEvent.findFirst({
    where: { incidentId },
    orderBy: { sequence: "desc" },
    select: { sequence: true },
  });
  return transaction.incidentEvent.create({
    data: {
      incidentId,
      type,
      sequence: (latest?.sequence ?? 0) + 1,
      createdAt,
    },
    select: { id: true, sequence: true },
  });
}

async function writeNotificationIntent(
  transaction: Transaction,
  run: RunIdentity,
  incidentId: string,
  event: { id: string; sequence: number },
  type: "OPENED" | "RESOLVED",
  occurredAt: Date,
  monitorName: string,
) {
  const destinations = await transaction.alertDestination.findMany({
    where: {
      workspaceId: run.workspaceId,
      enabled: true,
      deletedAt: null,
      OR: [{ type: "WEBHOOK" }, { type: "EMAIL", verifiedAt: { not: null } }],
      subscriptions: {
        some: {
          workspaceId: run.workspaceId,
          OR: [{ allMonitors: true }, { monitorId: run.monitorId }],
          ...(type === "OPENED"
            ? { incidentOpened: true }
            : { incidentResolved: true }),
        },
      },
    },
    orderBy: { id: "asc" },
    select: { id: true, type: true, version: true },
  });
  await transaction.outboxEvent.create({
    data: {
      kind: `incident.notification.${type.toLowerCase()}`,
      aggregateId: incidentId,
      payload: {
        incidentId,
        incidentEventId: event.id,
        workspaceId: run.workspaceId,
        monitorId: run.monitorId,
        monitorName,
        transitionSequence: event.sequence,
        eventType: type,
        occurredAt: occurredAt.toISOString(),
        transitionScheduledAt: run.scheduledAt.toISOString(),
        notificationEligibility: "ELIGIBLE_AT_TRANSITION",
        destinationSnapshot: destinations.map((destination) => ({
          destinationId: destination.id,
          destinationType: destination.type,
          destinationVersion: destination.version,
        })),
        payloadVersion: 1,
      },
    },
  });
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
      state.last_scheduled_at AS "lastScheduledAt",
      monitor.failure_threshold AS "failureThreshold",
      monitor.recovery_threshold AS "recoveryThreshold",
      monitor.name AS "monitorName"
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

  const maintenance = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT window.id
    FROM maintenance_windows AS window
    INNER JOIN maintenance_monitors AS link
      ON link.workspace_id = window.workspace_id
      AND link.maintenance_id = window.id
    WHERE window.workspace_id = ${run.workspaceId}::uuid
      AND link.monitor_id = ${run.monitorId}::uuid
      AND window.cancelled_at IS NULL
      AND window.starts_at <= ${run.scheduledAt}
      AND window.ends_at > ${run.scheduledAt}
    ORDER BY window.starts_at ASC, window.id ASC
    LIMIT 1
    FOR SHARE OF window, link
  `;
  if (maintenance[0]) {
    if (current.activeIncidentId && current.recoveryStreak > 0) {
      await transaction.incident.update({
        where: { id: current.activeIncidentId },
        data: { recoveryStartedAt: null },
      });
    }
    await transaction.monitorState.update({
      where: { monitorId: run.monitorId },
      data: {
        lastScheduledAt: run.scheduledAt,
        lastResultAt: observation.completedAt,
        failureStreak: 0,
        recoveryStreak: 0,
        version: { increment: 1 },
      },
    });
    return true;
  }

  const crossedBoundaries = await transaction.$queryRaw<
    Array<{ boundaryAt: Date }>
  >`
    SELECT LEAST(window.ends_at, COALESCE(window.cancelled_at, window.ends_at)) AS "boundaryAt"
    FROM maintenance_windows AS window
    INNER JOIN maintenance_monitors AS link
      ON link.workspace_id = window.workspace_id
      AND link.maintenance_id = window.id
    WHERE window.workspace_id = ${run.workspaceId}::uuid
      AND link.monitor_id = ${run.monitorId}::uuid
      AND window.starts_at < LEAST(window.ends_at, COALESCE(window.cancelled_at, window.ends_at))
      AND LEAST(window.ends_at, COALESCE(window.cancelled_at, window.ends_at)) <= ${run.scheduledAt}
      AND (
        ${current.lastScheduledAt}::timestamptz IS NULL
        OR LEAST(window.ends_at, COALESCE(window.cancelled_at, window.ends_at)) > ${current.lastScheduledAt}
      )
    ORDER BY "boundaryAt" DESC
    LIMIT 1
    FOR SHARE OF window, link
  `;
  if (crossedBoundaries[0]) {
    if (current.activeIncidentId && current.recoveryStreak > 0) {
      await transaction.incident.update({
        where: { id: current.activeIncidentId },
        data: { recoveryStartedAt: null },
      });
    }
    current.failureStreak = 0;
    current.recoveryStreak = 0;
  }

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
    if (endpointOutcome === "SUCCESS" && current.recoveryStreak === 0) {
      await appendIncidentEvent(
        transaction,
        current.activeIncidentId,
        "RECOVERY_STARTED",
        observation.completedAt,
      );
    }
    if (next.shouldResolveIncident) {
      const event = await appendIncidentEvent(
        transaction,
        current.activeIncidentId,
        "RESOLVED",
        observation.completedAt,
      );
      await writeNotificationIntent(
        transaction,
        run,
        current.activeIncidentId,
        event,
        "RESOLVED",
        observation.completedAt,
        current.monitorName ?? "Monitor",
      );
    }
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
    const event = await appendIncidentEvent(
      transaction,
      incident.id,
      "OPENED",
      observation.completedAt,
    );
    await writeNotificationIntent(
      transaction,
      run,
      incident.id,
      event,
      "OPENED",
      observation.completedAt,
      current.monitorName ?? "Monitor",
    );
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
