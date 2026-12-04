import type { DatabaseClient } from "@pulsewatch/database";

export const RAW_CHECK_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
export const RAW_CHECK_RETENTION_POLL_INTERVAL_MS = 60 * 60 * 1_000;

function validateBatchSize(batchSize: number): void {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5_000) {
    throw new RangeError("Retention batch size must be between 1 and 5000.");
  }
}

function validateMaxBatches(maxBatches: number): void {
  if (!Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 1_000) {
    throw new RangeError("Retention max batches must be between 1 and 1000.");
  }
}

/**
 * A raw check is only eligible for deletion once its hour bucket has a
 * matching hourly_rollups row, so retention never removes a result before
 * it has been durably aggregated (PRD FR-11).
 */
async function deleteBatch(
  database: Pick<DatabaseClient, "$transaction">,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT cr.id
        FROM check_results AS cr
        INNER JOIN hourly_rollups AS hr
          ON hr.monitor_id = cr.monitor_id
         AND hr.bucket_start = date_trunc('hour', cr.scheduled_at)
        WHERE cr.scheduled_at < ${cutoff}
        ORDER BY cr.scheduled_at ASC
        LIMIT ${batchSize}
        FOR UPDATE OF cr SKIP LOCKED
      )
      DELETE FROM check_results
      WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

/**
 * Removes raw check results older than the 30-day retention window, in
 * bounded batches so a long backlog never holds one long-running
 * transaction. Safe to call repeatedly (each batch commits independently),
 * so an interrupted run simply resumes on the next invocation.
 */
export async function retainRawChecks(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = 500,
  now = new Date(),
  maxBatches = 20,
): Promise<number> {
  validateBatchSize(batchSize);
  validateMaxBatches(maxBatches);
  const cutoff = new Date(now.getTime() - RAW_CHECK_RETENTION_MS);
  let totalDeleted = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const deletedCount = await deleteBatch(database, cutoff, batchSize);
    totalDeleted += deletedCount;
    if (deletedCount < batchSize) break;
  }
  return totalDeleted;
}
