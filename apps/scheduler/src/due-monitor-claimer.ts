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

export interface PlannedRun {
  id: string;
  workspaceId: string;
  monitorId: string;
  generation: number;
  scheduledAt: Date;
}

function validateBatchSize(batchSize: number): void {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
    throw new RangeError("Claim batch size must be between 1 and 1000.");
  }
}

async function selectDueMonitors(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  batchSize: number,
) {
  return transaction.$queryRaw<DueMonitor[]>`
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
  `;
}

export async function claimDueMonitors(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = DEFAULT_CLAIM_BATCH_SIZE,
): Promise<readonly DueMonitor[]> {
  validateBatchSize(batchSize);
  return database.$transaction((transaction) =>
    selectDueMonitors(transaction, batchSize),
  );
}

export async function planDueRuns(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = DEFAULT_CLAIM_BATCH_SIZE,
): Promise<readonly PlannedRun[]> {
  validateBatchSize(batchSize);
  return database.$transaction(async (transaction) => {
    const monitors = await selectDueMonitors(transaction, batchSize);
    const planned: PlannedRun[] = [];
    for (const monitor of monitors) {
      const run = await transaction.checkRun.create({
        data: {
          workspaceId: monitor.workspaceId,
          monitorId: monitor.id,
          generation: monitor.generation,
          scheduledAt: monitor.nextDueAt,
        },
        select: {
          id: true,
          workspaceId: true,
          monitorId: true,
          generation: true,
          scheduledAt: true,
        },
      });
      const advanced = await transaction.monitor.updateMany({
        where: {
          id: monitor.id,
          workspaceId: monitor.workspaceId,
          generation: monitor.generation,
          enabled: true,
          deletedAt: null,
          nextDueAt: monitor.nextDueAt,
        },
        data: {
          nextDueAt: new Date(
            monitor.nextDueAt.getTime() + monitor.intervalSeconds * 1_000,
          ),
        },
      });
      if (advanced.count !== 1) {
        throw new Error("Due monitor changed while planning its run.");
      }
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
      planned.push(run);
    }
    return planned;
  });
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
