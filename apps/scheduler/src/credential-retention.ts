import type { DatabaseClient } from "@pulsewatch/database";

export const CREDENTIAL_RETENTION_POLL_INTERVAL_MS = 60 * 60 * 1_000;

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

async function deleteSessionBatch(
  database: Pick<DatabaseClient, "$transaction">,
  now: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT id FROM sessions
        WHERE expires_at < ${now}
        ORDER BY expires_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM sessions WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

async function deleteAccountTokenBatch(
  database: Pick<DatabaseClient, "$transaction">,
  now: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT id FROM account_tokens
        WHERE expires_at < ${now}
        ORDER BY expires_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM account_tokens WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

async function deleteDestinationVerificationTokenBatch(
  database: Pick<DatabaseClient, "$transaction">,
  now: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT id FROM destination_verification_tokens
        WHERE expires_at < ${now}
        ORDER BY expires_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM destination_verification_tokens
      WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

async function deleteIdempotencyRecordBatch(
  database: Pick<DatabaseClient, "$transaction">,
  now: Date,
  batchSize: number,
): Promise<number> {
  return database.$transaction(async (transaction) => {
    const deleted = await transaction.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT id FROM idempotency_records
        WHERE expires_at < ${now}
        ORDER BY expires_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM idempotency_records WHERE id IN (SELECT id FROM candidates)
      RETURNING id
    `;
    return deleted.length;
  });
}

async function drainCategory(
  deleteBatch: (
    database: Pick<DatabaseClient, "$transaction">,
    now: Date,
    batchSize: number,
  ) => Promise<number>,
  database: Pick<DatabaseClient, "$transaction">,
  now: Date,
  batchSize: number,
  maxBatches: number,
): Promise<number> {
  let totalDeleted = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const deletedCount = await deleteBatch(database, now, batchSize);
    totalDeleted += deletedCount;
    if (deletedCount < batchSize) break;
  }
  return totalDeleted;
}

export interface CredentialRetentionResult {
  sessionsDeleted: number;
  accountTokensDeleted: number;
  destinationVerificationTokensDeleted: number;
  idempotencyRecordsDeleted: number;
}

/**
 * Removes expired sessions, one-time account/destination-verification
 * tokens, and expired idempotency (replay-protection) records in bounded,
 * independently-committed batches per category. Every category is scoped
 * to rows whose own `expires_at` has already passed, so active sessions
 * and unexpired idempotency keys for in-flight jobs are never touched.
 * Safe to call repeatedly; an interrupted run resumes on the next
 * invocation.
 */
export async function retainExpiredCredentials(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = 500,
  now = new Date(),
  maxBatches = 20,
): Promise<CredentialRetentionResult> {
  validateBatchSize(batchSize);
  validateMaxBatches(maxBatches);
  return {
    sessionsDeleted: await drainCategory(
      deleteSessionBatch,
      database,
      now,
      batchSize,
      maxBatches,
    ),
    accountTokensDeleted: await drainCategory(
      deleteAccountTokenBatch,
      database,
      now,
      batchSize,
      maxBatches,
    ),
    destinationVerificationTokensDeleted: await drainCategory(
      deleteDestinationVerificationTokenBatch,
      database,
      now,
      batchSize,
      maxBatches,
    ),
    idempotencyRecordsDeleted: await drainCategory(
      deleteIdempotencyRecordBatch,
      database,
      now,
      batchSize,
      maxBatches,
    ),
  };
}
