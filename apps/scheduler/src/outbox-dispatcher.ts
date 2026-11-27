import { setTimeout as wait } from "node:timers/promises";
import type { DatabaseClient, Prisma } from "@pulsewatch/database";

export const OUTBOX_POLL_INTERVAL_MS = 500;
export const CHECK_RUN_DISPATCH_KIND = "check-run.dispatch";

export interface RunDispatchEvent {
  id: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  attemptCount: number;
}

export type RunDispatchDelivery = (event: RunDispatchEvent) => Promise<void>;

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

    await deliver(event);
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

export interface PollOutboxOptions {
  signal: AbortSignal;
  dispatch(): Promise<boolean>;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

export async function pollRunOutbox(options: PollOutboxOptions): Promise<void> {
  const sleep =
    options.sleep ??
    ((milliseconds, signal) =>
      wait(milliseconds, undefined, { signal }).then(() => undefined));
  while (!options.signal.aborted) {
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
