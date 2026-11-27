import { setTimeout as wait } from "node:timers/promises";
import type { DatabaseClient, Prisma } from "@pulsewatch/database";

export const OUTBOX_POLL_INTERVAL_MS = 500;
export const OUTBOX_METRICS_INTERVAL_MS = 30_000;
export const MAX_DISPATCH_RETRY_MS = 5 * 60_000;
export const CHECK_RUN_DISPATCH_KIND = "check-run.dispatch";

export interface RunDispatchEvent {
  id: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  attemptCount: number;
}

export type RunDispatchDelivery = (event: RunDispatchEvent) => Promise<void>;

export function dispatchRetryDelayMs(attemptCount: number): number {
  return Math.min(
    1_000 * 2 ** Math.min(Math.max(attemptCount - 1, 0), 8),
    MAX_DISPATCH_RETRY_MS,
  );
}

export async function dispatchNextRunEvent(
  database: Pick<DatabaseClient, "$transaction">,
  deliver: RunDispatchDelivery,
  now = new Date(),
): Promise<boolean> {
  return database.$transaction(async (transaction) => {
    const events = await transaction.$queryRaw<RunDispatchEvent[]>`
      SELECT id, aggregate_id AS "aggregateId", payload, attempt_count AS "attemptCount"
      FROM outbox_events
      WHERE kind = ${CHECK_RUN_DISPATCH_KIND}
        AND dispatched_at IS NULL
        AND retry_at <= ${now}
      ORDER BY retry_at ASC, created_at ASC, id ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
    const event = events[0];
    if (!event) return false;

    try {
      await deliver(event);
    } catch {
      const attemptCount = event.attemptCount + 1;
      const retained = await transaction.outboxEvent.updateMany({
        where: { id: event.id, dispatchedAt: null },
        data: {
          attemptCount,
          retryAt: new Date(now.getTime() + dispatchRetryDelayMs(attemptCount)),
          lastErrorCode: "QUEUE_DISPATCH_FAILED",
        },
      });
      if (retained.count !== 1) {
        throw new Error(
          "Claimed outbox event changed before retry scheduling.",
        );
      }
      return true;
    }
    const completed = await transaction.outboxEvent.updateMany({
      where: { id: event.id, dispatchedAt: null },
      data: { dispatchedAt: now, lastErrorCode: null },
    });
    if (completed.count !== 1) {
      throw new Error("Claimed outbox event changed before completion.");
    }
    return true;
  });
}

export interface OutboxBacklogMetrics {
  pendingCount: number;
  dueCount: number;
  oldestAgeMs: number;
}

export async function readOutboxBacklogMetrics(
  database: Pick<DatabaseClient, "$queryRaw">,
  now = new Date(),
): Promise<OutboxBacklogMetrics> {
  const rows = await database.$queryRaw<
    Array<{
      pendingCount: number;
      dueCount: number;
      oldestCreatedAt: Date | null;
    }>
  >`
    SELECT
      COUNT(*)::int AS "pendingCount",
      COUNT(*) FILTER (WHERE retry_at <= ${now})::int AS "dueCount",
      MIN(created_at) AS "oldestCreatedAt"
    FROM outbox_events
    WHERE kind = ${CHECK_RUN_DISPATCH_KIND}
      AND dispatched_at IS NULL
  `;
  const row = rows[0] ?? {
    pendingCount: 0,
    dueCount: 0,
    oldestCreatedAt: null,
  };
  return {
    pendingCount: row.pendingCount,
    dueCount: row.dueCount,
    oldestAgeMs: row.oldestCreatedAt
      ? Math.max(0, now.getTime() - row.oldestCreatedAt.getTime())
      : 0,
  };
}

export interface PollOutboxOptions {
  signal: AbortSignal;
  dispatch(): Promise<boolean>;
  observe?: () => Promise<void>;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  monotonicNow?: () => number;
}

export async function pollRunOutbox(options: PollOutboxOptions): Promise<void> {
  const sleep =
    options.sleep ??
    ((milliseconds, signal) =>
      wait(milliseconds, undefined, { signal }).then(() => undefined));
  const monotonicNow = options.monotonicNow ?? (() => performance.now());
  let nextObservationAt = 0;
  while (!options.signal.aborted) {
    const currentTime = monotonicNow();
    if (options.observe && currentTime >= nextObservationAt) {
      await options.observe();
      nextObservationAt = currentTime + OUTBOX_METRICS_INTERVAL_MS;
    }
    const dispatched = await options.dispatch();
    if (dispatched) continue;
    try {
      await sleep(OUTBOX_POLL_INTERVAL_MS, options.signal);
    } catch (error) {
      if (options.signal.aborted) return;
      throw error;
    }
  }
}
