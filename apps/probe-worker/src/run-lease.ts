import type { DatabaseClient } from "@pulsewatch/database";

export const RUN_LEASE_SAFETY_MARGIN_MS = 5_000;

export interface RunLease {
  runId: string;
  fencingToken: bigint;
  leaseUntil: Date;
  timeoutMs: number;
  attemptCount: number;
}

export class StaleRunLeaseError extends Error {
  constructor() {
    super("Run lease is stale or expired.");
    this.name = "StaleRunLeaseError";
  }
}

export async function acquireRunLease(
  database: Pick<DatabaseClient, "$transaction">,
  runId: string,
  now = new Date(),
): Promise<RunLease | null> {
  return database.$transaction(async (transaction) => {
    const current = await transaction.checkRun.findFirst({
      where: {
        id: runId,
        completedAt: null,
        state: { in: ["PLANNED", "DISPATCHED", "RUNNING"] },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
      },
      select: {
        workspaceId: true,
        monitorId: true,
        generation: true,
        scheduledAt: true,
        state: true,
        leaseUntil: true,
        fencingToken: true,
        attemptCount: true,
        startedAt: true,
      },
    });
    if (!current) return null;
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${current.monitorId}, 0))`;
    const configurations = await transaction.$queryRaw<
      Array<{
        generation: number;
        enabled: boolean;
        deletedAt: Date | null;
        timeoutMs: number;
        workspaceDeletingAt: Date | null;
      }>
    >`
      SELECT
        m.generation,
        m.enabled,
        m.deleted_at AS "deletedAt",
        m.timeout_ms AS "timeoutMs",
        w.deleting_at AS "workspaceDeletingAt"
      FROM monitors AS m
      INNER JOIN workspaces AS w ON w.id = m.workspace_id
      WHERE m.id = ${current.monitorId}::uuid
        AND m.workspace_id = ${current.workspaceId}::uuid
      FOR SHARE OF m, w
    `;
    const configuration = configurations[0];
    const invalidCode = !configuration
      ? "MONITOR_UNAVAILABLE"
      : configuration.workspaceDeletingAt
        ? "WORKSPACE_DELETING"
        : configuration.deletedAt
          ? "MONITOR_DELETED"
          : !configuration.enabled
            ? "MONITOR_PAUSED"
            : configuration.generation !== current.generation
              ? "STALE_GENERATION"
              : null;
    if (invalidCode) {
      const skipped = await transaction.checkRun.updateMany({
        where: {
          id: runId,
          state: current.state,
          fencingToken: current.fencingToken,
          completedAt: null,
        },
        data: { state: "SKIPPED", completedAt: now, leaseUntil: null },
      });
      if (skipped.count !== 1) return null;
      await transaction.checkResult.create({
        data: {
          runId,
          workspaceId: current.workspaceId,
          monitorId: current.monitorId,
          scheduledAt: current.scheduledAt,
          startedAt: now,
          completedAt: now,
          outcome: "SKIPPED",
          region: "probe-worker",
          safeErrorCode: invalidCode,
        },
      });
      return null;
    }
    if (!configuration) throw new Error("Monitor configuration unavailable.");
    const overlapping = await transaction.checkRun.findFirst({
      where: {
        id: { not: runId },
        monitorId: current.monitorId,
        state: "RUNNING",
        completedAt: null,
        leaseUntil: { gt: now },
      },
      select: { id: true },
    });
    if (overlapping) {
      const skipped = await transaction.checkRun.updateMany({
        where: {
          id: runId,
          state: current.state,
          fencingToken: current.fencingToken,
          completedAt: null,
        },
        data: {
          state: "SKIPPED",
          completedAt: now,
          leaseUntil: null,
        },
      });
      if (skipped.count !== 1) return null;
      await transaction.checkResult.create({
        data: {
          runId,
          workspaceId: current.workspaceId,
          monitorId: current.monitorId,
          scheduledAt: current.scheduledAt,
          startedAt: now,
          completedAt: now,
          outcome: "SKIPPED",
          region: "probe-worker",
          safeErrorCode: "OVERLAPPING_RUN",
        },
      });
      await transaction.monitorState.update({
        where: { monitorId: current.monitorId },
        data: {
          health: "UNKNOWN",
          lastScheduledAt: current.scheduledAt,
          lastResultAt: now,
          failureStreak: 0,
          recoveryStreak: 0,
        },
      });
      return null;
    }
    const leaseUntil = new Date(
      now.getTime() + configuration.timeoutMs + RUN_LEASE_SAFETY_MARGIN_MS,
    );
    const acquired = await transaction.checkRun.updateMany({
      where: {
        id: runId,
        state: current.state,
        fencingToken: current.fencingToken,
        leaseUntil: current.leaseUntil,
        completedAt: null,
      },
      data: {
        state: "RUNNING",
        leaseUntil,
        fencingToken: { increment: 1 },
        attemptCount: { increment: 1 },
        startedAt: current.startedAt ?? now,
      },
    });
    if (acquired.count !== 1) return null;
    return {
      runId,
      fencingToken: current.fencingToken + 1n,
      leaseUntil,
      timeoutMs: configuration.timeoutMs,
      attemptCount: current.attemptCount + 1,
    };
  });
}

type LeaseTransaction = Parameters<
  Parameters<DatabaseClient["$transaction"]>[0]
>[0];

export async function withCurrentRunLease<T>(
  database: Pick<DatabaseClient, "$transaction">,
  lease: Pick<RunLease, "runId" | "fencingToken">,
  work: (transaction: LeaseTransaction) => Promise<T>,
): Promise<T> {
  return database.$transaction(async (transaction) => {
    const current = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM check_runs
      WHERE id = ${lease.runId}::uuid
        AND fencing_token = ${lease.fencingToken}
        AND (
          (
            state = 'RUNNING'
            AND lease_until > CURRENT_TIMESTAMP
            AND completed_at IS NULL
          )
          OR (state = 'COMPLETED' AND completed_at IS NOT NULL)
        )
      FOR UPDATE
    `;
    if (!current[0]) throw new StaleRunLeaseError();

    const result = await work(transaction);
    const stillCurrent = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM check_runs
      WHERE id = ${lease.runId}::uuid
        AND fencing_token = ${lease.fencingToken}
        AND (
          lease_until > CURRENT_TIMESTAMP
          OR (state = 'COMPLETED' AND completed_at IS NOT NULL)
        )
      FOR UPDATE
    `;
    if (!stillCurrent[0]) throw new StaleRunLeaseError();
    return result;
  });
}
