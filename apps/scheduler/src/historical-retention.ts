import type { DatabaseClient } from "@pulsewatch/database";
import { isForeignKeyConstraintError } from "@pulsewatch/database";

export const HISTORICAL_RETENTION_MS = 180 * 24 * 60 * 60 * 1_000;
export const HISTORICAL_RETENTION_POLL_INTERVAL_MS = 60 * 60 * 1_000;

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

async function deleteAuditLogBatch(
  database: Pick<DatabaseClient, "$transaction">,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT id FROM audit_logs
        WHERE created_at < ${cutoff}
        ORDER BY created_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM audit_logs WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

async function deleteHourlyRollupBatch(
  database: Pick<DatabaseClient, "$transaction">,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT id FROM hourly_rollups
        WHERE bucket_start < ${cutoff}
        ORDER BY bucket_start ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM hourly_rollups WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

/**
 * Deleting an incident cascades its events and notification history (the
 * combined incident/delivery policy), so those never need a separate pass.
 * Each candidate is deleted one at a time so a foreign-key conflict (for
 * example a still-fresh delivery coalesced into one of this incident's
 * notification events) only skips that single incident instead of failing
 * the whole batch; it is retried on a later run once the blocker ages out.
 */
async function deleteIncidentBatch(
  database: Pick<DatabaseClient, "$transaction">,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  const candidates = await database.$transaction(
    (transaction) =>
      transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM incidents
      WHERE resolved_at IS NOT NULL AND resolved_at < ${cutoff}
      ORDER BY resolved_at ASC
      LIMIT ${batchSize}
    `,
  );
  let deletedCount = 0;
  for (const candidate of candidates) {
    try {
      await database.$transaction((transaction) =>
        transaction.incident.delete({ where: { id: candidate.id } }),
      );
      deletedCount += 1;
    } catch (error) {
      if (!isForeignKeyConstraintError(error)) throw error;
    }
  }
  return deletedCount;
}

async function drainCategory(
  deleteBatch: (
    database: Pick<DatabaseClient, "$transaction">,
    cutoff: Date,
    batchSize: number,
  ) => Promise<number>,
  database: Pick<DatabaseClient, "$transaction">,
  cutoff: Date,
  batchSize: number,
  maxBatches: number,
): Promise<number> {
  let totalDeleted = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const deletedCount = await deleteBatch(database, cutoff, batchSize);
    totalDeleted += deletedCount;
    if (deletedCount < batchSize) break;
  }
  return totalDeleted;
}

export interface HistoricalRetentionResult {
  auditLogsDeleted: number;
  hourlyRollupsDeleted: number;
  incidentsDeleted: number;
}

/**
 * Applies the 180-day incident/delivery, audit, and rollup retention
 * policies in bounded, independently-committed batches per category.
 * Incidents are only eligible once resolved, so unresolved (active) work
 * is never touched. Safe to call repeatedly; an interrupted run resumes
 * on the next invocation.
 */
export async function retainHistoricalRecords(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = 500,
  now = new Date(),
  maxBatches = 20,
): Promise<HistoricalRetentionResult> {
  validateBatchSize(batchSize);
  validateMaxBatches(maxBatches);
  const cutoff = new Date(now.getTime() - HISTORICAL_RETENTION_MS);
  return {
    auditLogsDeleted: await drainCategory(
      deleteAuditLogBatch,
      database,
      cutoff,
      batchSize,
      maxBatches,
    ),
    hourlyRollupsDeleted: await drainCategory(
      deleteHourlyRollupBatch,
      database,
      cutoff,
      batchSize,
      maxBatches,
    ),
    incidentsDeleted: await drainCategory(
      deleteIncidentBatch,
      database,
      cutoff,
      batchSize,
      maxBatches,
    ),
  };
}
