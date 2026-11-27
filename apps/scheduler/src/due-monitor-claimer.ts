import { setTimeout as wait } from "node:timers/promises";
import type { DatabaseClient } from "@pulsewatch/database";

export const SCHEDULER_POLL_INTERVAL_MS = 2_000;
export const DEFAULT_CLAIM_BATCH_SIZE = 100;

export interface DueMonitor {
  id: string;
  workspaceId: string;
  generation: number;
  nextDueAt: Date;
  intervalSeconds: number;
}

export async function claimDueMonitors(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = DEFAULT_CLAIM_BATCH_SIZE,
): Promise<readonly DueMonitor[]> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
    throw new RangeError("Claim batch size must be between 1 and 1000.");
  }
  return database.$transaction(
    (transaction) =>
      transaction.$queryRaw<DueMonitor[]>`
      SELECT
        m.id,
        m.workspace_id AS "workspaceId",
        m.generation,
        m.next_due_at AS "nextDueAt",
        m.interval_seconds AS "intervalSeconds"
      FROM monitors AS m
      INNER JOIN workspaces AS w ON w.id = m.workspace_id
      WHERE m.enabled = TRUE
        AND m.deleted_at IS NULL
        AND w.deleting_at IS NULL
        AND m.next_due_at IS NOT NULL
        AND m.next_due_at <= CURRENT_TIMESTAMP
      ORDER BY m.next_due_at ASC, m.id ASC
      LIMIT ${batchSize}
      FOR UPDATE OF m SKIP LOCKED
    `,
  );
}

export interface PollDueMonitorOptions {
  signal: AbortSignal;
  claim(): Promise<unknown>;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

export async function pollDueMonitors(
  options: PollDueMonitorOptions,
): Promise<void> {
  const sleep =
    options.sleep ??
    ((milliseconds, signal) =>
      wait(milliseconds, undefined, { signal }).then(() => undefined));
  while (!options.signal.aborted) {
    await options.claim();
    try {
      await sleep(SCHEDULER_POLL_INTERVAL_MS, options.signal);
    } catch (error) {
      if (options.signal.aborted) return;
      throw error;
    }
  }
}
