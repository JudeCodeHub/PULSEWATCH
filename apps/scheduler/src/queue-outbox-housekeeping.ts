import type { DatabaseClient } from "@pulsewatch/database";
import type { ProbeQueue } from "./bullmq-dispatch.js";

export const QUEUE_OUTBOX_HOUSEKEEPING_POLL_INTERVAL_MS = 60 * 60 * 1_000;

/**
 * Dispatch reconciliation only ever looks back
 * RECONCILIATION_REDISPATCH_DELAY_MS (10 seconds, run-reconciler.ts) to
 * decide whether a run was already dispatched, so a dispatched outbox row
 * has no further evidentiary value well before this. A one-hour margin
 * leaves plenty of room to inspect recent dispatch history while bounding
 * table growth.
 */
export const OUTBOX_EVENT_RETENTION_MS = 60 * 60 * 1_000;

/** Grace period before a terminal BullMQ job is eligible for cleanup. */
export const PROBE_QUEUE_JOB_GRACE_MS = 60 * 60 * 1_000;

export const PROBE_QUEUE_CLEAN_LIMIT = 1_000;
export const PROBE_QUEUE_EVENT_STREAM_MAX_LENGTH = 10_000;

function validateBatchSize(batchSize: number): void {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5_000) {
    throw new RangeError("Housekeeping batch size must be between 1 and 5000.");
  }
}

function validateMaxBatches(maxBatches: number): void {
  if (!Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 1_000) {
    throw new RangeError(
      "Housekeeping max batches must be between 1 and 1000.",
    );
  }
}

/**
 * Removes terminal outbox events (already dispatched) older than the
 * retention margin, in bounded, independently-committed batches. Rows
 * that are still undispatched, or dispatched too recently to be outside
 * reconciliation's lookback window, are never touched.
 */
export async function retainOutboxEvents(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = 500,
  now = new Date(),
  maxBatches = 20,
): Promise<number> {
  validateBatchSize(batchSize);
  validateMaxBatches(maxBatches);
  const cutoff = new Date(now.getTime() - OUTBOX_EVENT_RETENTION_MS);
  let totalDeleted = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const deletedCount = await database.$transaction(async (transaction) => {
      const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
        WITH candidates AS (
          SELECT id FROM outbox_events
          WHERE dispatched_at IS NOT NULL AND dispatched_at < ${cutoff}
          ORDER BY dispatched_at ASC
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        DELETE FROM outbox_events WHERE id IN (SELECT id FROM candidates)
        RETURNING id
      `;
      return deleted.length;
    });
    totalDeleted += deletedCount;
    if (deletedCount < batchSize) break;
  }
  return totalDeleted;
}

/**
 * Bounds Redis growth from the probe queue: removes completed/failed jobs
 * past their grace period and trims the queue's event stream. Active,
 * waiting, and delayed jobs are untouched, so in-flight dispatch work is
 * never affected.
 */
export async function cleanProbeQueue(queue: ProbeQueue): Promise<void> {
  await queue.clean(
    PROBE_QUEUE_JOB_GRACE_MS,
    PROBE_QUEUE_CLEAN_LIMIT,
    "completed",
  );
  await queue.clean(
    PROBE_QUEUE_JOB_GRACE_MS,
    PROBE_QUEUE_CLEAN_LIMIT,
    "failed",
  );
  await queue.trimEvents(PROBE_QUEUE_EVENT_STREAM_MAX_LENGTH);
}
