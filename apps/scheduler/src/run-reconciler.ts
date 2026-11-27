import type { DatabaseClient } from "@pulsewatch/database";

export const RECONCILIATION_REDISPATCH_DELAY_MS = 10_000;

interface IncompleteRun {
  id: string;
  workspaceId: string;
  monitorId: string;
  generation: number;
  scheduledAt: Date;
  intervalSeconds: number;
  currentGeneration: number;
  enabled: boolean;
  deletedAt: Date | null;
  workspaceDeletingAt: Date | null;
}

export async function reconcileIncompleteRuns(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = 100,
  now = new Date(),
): Promise<number> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
    throw new RangeError(
      "Reconciliation batch size must be between 1 and 1000.",
    );
  }
  return database.$transaction(async (transaction) => {
    const runs = await transaction.$queryRaw<IncompleteRun[]>`
      SELECT
        r.id,
        r.workspace_id AS "workspaceId",
        r.monitor_id AS "monitorId",
        r.generation,
        r.scheduled_at AS "scheduledAt",
        m.interval_seconds AS "intervalSeconds",
        m.generation AS "currentGeneration",
        m.enabled,
        m.deleted_at AS "deletedAt",
        w.deleting_at AS "workspaceDeletingAt"
      FROM check_runs AS r
      INNER JOIN monitors AS m ON m.id = r.monitor_id
      INNER JOIN workspaces AS w ON w.id = r.workspace_id
      WHERE r.completed_at IS NULL
        AND r.state IN ('PLANNED', 'DISPATCHED', 'RUNNING')
        AND (r.state <> 'RUNNING' OR r.lease_until <= ${now})
        AND NOT EXISTS (
          SELECT 1 FROM check_results AS result WHERE result.run_id = r.id
        )
        AND NOT EXISTS (
          SELECT 1
          FROM outbox_events AS event
          WHERE event.kind = 'check-run.dispatch'
            AND event.aggregate_id = r.id
            AND (
              event.dispatched_at IS NULL
              OR event.created_at > ${new Date(now.getTime() - RECONCILIATION_REDISPATCH_DELAY_MS)}
            )
        )
      ORDER BY r.scheduled_at ASC, r.id ASC
      LIMIT ${batchSize}
      FOR UPDATE OF r SKIP LOCKED
    `;
    for (const run of runs) {
      const current =
        run.enabled &&
        run.deletedAt === null &&
        run.workspaceDeletingAt === null &&
        run.generation === run.currentGeneration;
      const timely =
        now.getTime() - run.scheduledAt.getTime() <=
        run.intervalSeconds * 1_000;
      if (current && timely) {
        await transaction.checkRun.update({
          where: { id: run.id },
          data: { state: "DISPATCHED", leaseUntil: null },
        });
        await transaction.outboxEvent.create({
          data: {
            kind: "check-run.dispatch",
            aggregateId: run.id,
            payload: {
              runId: run.id,
              workspaceId: run.workspaceId,
              monitorId: run.monitorId,
              generation: run.generation,
              scheduledAt: run.scheduledAt.toISOString(),
            },
          },
        });
        continue;
      }

      await transaction.checkRun.update({
        where: { id: run.id },
        data: { state: "EXPIRED", completedAt: now, leaseUntil: null },
      });
      await transaction.checkResult.create({
        data: {
          runId: run.id,
          workspaceId: run.workspaceId,
          monitorId: run.monitorId,
          scheduledAt: run.scheduledAt,
          startedAt: now,
          completedAt: now,
          outcome: "UNKNOWN",
          region: "scheduler",
          safeErrorCode: current ? "RUN_EXPIRED" : "RUN_INVALIDATED",
        },
      });
      await transaction.monitorState.updateMany({
        where: {
          monitorId: run.monitorId,
          monitor: { generation: run.generation },
          OR: [
            { lastScheduledAt: null },
            { lastScheduledAt: { lt: run.scheduledAt } },
          ],
        },
        data: {
          health: "UNKNOWN",
          lastScheduledAt: run.scheduledAt,
          lastResultAt: now,
          failureStreak: 0,
          recoveryStreak: 0,
        },
      });
    }
    return runs.length;
  });
}
