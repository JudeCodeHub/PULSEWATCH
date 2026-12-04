import { Injectable } from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const RUN_COUNT_WINDOW_MS = 60 * 60 * 1_000;
const CHECK_RUN_DISPATCH_KIND = "check-run.dispatch";

export interface SchedulerMetricsSnapshot {
  dueLagSeconds: number;
  dueMonitorsCount: number;
  outboxPendingCount: number;
  outboxDueCount: number;
  outboxOldestUndispatchedAgeSeconds: number;
  completedRunsCount: number;
  unknownResultsCount: number;
}

/**
 * Computes PRD §13's scheduler/outbox observability signals (due lag,
 * queue backlog, oldest undispatched age, completed/unknown run counts)
 * directly from shared Postgres state, since the scheduler process has no
 * HTTP server of its own to expose them from.
 */
@Injectable()
export class SchedulerMetricsService {
  constructor(private readonly database: DatabaseService) {}

  async snapshot(now = new Date()): Promise<SchedulerMetricsSnapshot> {
    const [dueRows, outboxRows, completedRunsCount, unknownResultsCount] =
      await Promise.all([
        this.database.db.$queryRaw<
          Array<{ dueCount: bigint; oldestDueAt: Date | null }>
        >`
          SELECT
            COUNT(*)::bigint AS "dueCount",
            MIN(next_due_at) AS "oldestDueAt"
          FROM monitors
          WHERE enabled = TRUE
            AND deleted_at IS NULL
            AND next_due_at IS NOT NULL
            AND next_due_at < ${now}
        `,
        this.database.db.$queryRaw<
          Array<{
            pendingCount: bigint;
            dueCount: bigint;
            oldestCreatedAt: Date | null;
          }>
        >`
          SELECT
            COUNT(*)::bigint AS "pendingCount",
            COUNT(*) FILTER (WHERE retry_at <= ${now})::bigint AS "dueCount",
            MIN(created_at) AS "oldestCreatedAt"
          FROM outbox_events
          WHERE kind = ${CHECK_RUN_DISPATCH_KIND}
            AND dispatched_at IS NULL
        `,
        this.database.db.checkRun.count({
          where: {
            state: "COMPLETED",
            completedAt: { gte: new Date(now.getTime() - RUN_COUNT_WINDOW_MS) },
          },
        }),
        this.database.db.checkResult.count({
          where: {
            outcome: "UNKNOWN",
            completedAt: { gte: new Date(now.getTime() - RUN_COUNT_WINDOW_MS) },
          },
        }),
      ]);
    const due = dueRows[0];
    const outbox = outboxRows[0];
    return {
      dueLagSeconds: due?.oldestDueAt
        ? Math.max(0, (now.getTime() - due.oldestDueAt.getTime()) / 1_000)
        : 0,
      dueMonitorsCount: Number(due?.dueCount ?? 0n),
      outboxPendingCount: Number(outbox?.pendingCount ?? 0n),
      outboxDueCount: Number(outbox?.dueCount ?? 0n),
      outboxOldestUndispatchedAgeSeconds: outbox?.oldestCreatedAt
        ? Math.max(
            0,
            (now.getTime() - outbox.oldestCreatedAt.getTime()) / 1_000,
          )
        : 0,
      completedRunsCount,
      unknownResultsCount,
    };
  }
}
