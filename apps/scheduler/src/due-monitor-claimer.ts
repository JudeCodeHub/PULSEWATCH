import { setTimeout as wait } from "node:timers/promises";
import type { DatabaseClient } from "@pulsewatch/database";

export const SCHEDULER_POLL_INTERVAL_MS = 2_000;
export const DEFAULT_CLAIM_BATCH_SIZE = 100;
export const DEFAULT_MAX_PER_WORKSPACE = 10;

export interface DueMonitor {
  id: string;
  workspaceId: string;
  generation: number;
  nextDueAt: Date;
  claimedAt: Date;
  intervalSeconds: number;
}

export interface PlannedRun {
  id: string;
  workspaceId: string;
  monitorId: string;
  generation: number;
  scheduledAt: Date;
  state: "PLANNED" | "EXPIRED";
}

function validateBatchSize(batchSize: number): void {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
    throw new RangeError("Claim batch size must be between 1 and 1000.");
  }
}

function validateWorkspaceLimit(maxPerWorkspace: number, batchSize: number) {
  if (
    !Number.isInteger(maxPerWorkspace) ||
    maxPerWorkspace < 1 ||
    maxPerWorkspace > 100 ||
    maxPerWorkspace > batchSize
  ) {
    throw new RangeError(
      "Per-workspace claim limit must be between 1 and the batch size.",
    );
  }
}

async function selectDueMonitors(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  batchSize: number,
  maxPerWorkspace: number,
) {
  return transaction.$queryRaw<DueMonitor[]>`
    WITH ranked_due AS (
      SELECT candidate.id,
        ROW_NUMBER() OVER (
          PARTITION BY candidate.workspace_id
          ORDER BY candidate.next_due_at ASC, candidate.id ASC
        ) AS workspace_rank
      FROM monitors AS candidate
      INNER JOIN workspaces AS candidate_workspace ON candidate_workspace.id = candidate.workspace_id
      WHERE candidate.enabled = TRUE
        AND candidate.deleted_at IS NULL
        AND candidate_workspace.deleting_at IS NULL
        AND candidate.next_due_at IS NOT NULL
        AND candidate.next_due_at <= CURRENT_TIMESTAMP
    )
    SELECT
      m.id,
      m.workspace_id AS "workspaceId",
      m.generation,
      m.next_due_at AS "nextDueAt",
      CURRENT_TIMESTAMP AS "claimedAt",
      m.interval_seconds AS "intervalSeconds"
    FROM monitors AS m
    INNER JOIN ranked_due AS ranked ON ranked.id = m.id
    INNER JOIN workspaces AS w ON w.id = m.workspace_id
    WHERE ranked.workspace_rank <= ${maxPerWorkspace}
      AND m.enabled = TRUE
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
  maxPerWorkspace = Math.min(DEFAULT_MAX_PER_WORKSPACE, batchSize),
): Promise<readonly DueMonitor[]> {
  validateBatchSize(batchSize);
  validateWorkspaceLimit(maxPerWorkspace, batchSize);
  return database.$transaction((transaction) =>
    selectDueMonitors(transaction, batchSize, maxPerWorkspace),
  );
}

export async function planDueRuns(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = DEFAULT_CLAIM_BATCH_SIZE,
  maxPerWorkspace = Math.min(DEFAULT_MAX_PER_WORKSPACE, batchSize),
): Promise<readonly PlannedRun[]> {
  validateBatchSize(batchSize);
  validateWorkspaceLimit(maxPerWorkspace, batchSize);
  return database.$transaction(async (transaction) => {
    const monitors = await selectDueMonitors(
      transaction,
      batchSize,
      maxPerWorkspace,
    );
    const planned: PlannedRun[] = [];
    for (const monitor of monitors) {
      const intervalMs = monitor.intervalSeconds * 1_000;
      const latenessMs = Math.max(
        0,
        monitor.claimedAt.getTime() - monitor.nextDueAt.getTime(),
      );
      const expired = latenessMs > intervalMs;
      const cadenceSteps = expired
        ? Math.floor(latenessMs / intervalMs) + 1
        : 1;
      const run = await transaction.checkRun.create({
        data: {
          workspaceId: monitor.workspaceId,
          monitorId: monitor.id,
          generation: monitor.generation,
          scheduledAt: monitor.nextDueAt,
          ...(expired
            ? { state: "EXPIRED" as const, completedAt: monitor.claimedAt }
            : {}),
        },
        select: {
          id: true,
          workspaceId: true,
          monitorId: true,
          generation: true,
          scheduledAt: true,
          state: true,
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
            monitor.nextDueAt.getTime() + cadenceSteps * intervalMs,
          ),
        },
      });
      if (advanced.count !== 1) {
        throw new Error("Due monitor changed while planning its run.");
      }
      if (expired) {
        await transaction.checkResult.create({
          data: {
            runId: run.id,
            workspaceId: run.workspaceId,
            monitorId: run.monitorId,
            scheduledAt: run.scheduledAt,
            startedAt: monitor.claimedAt,
            completedAt: monitor.claimedAt,
            outcome: "UNKNOWN",
            region: "scheduler",
            safeErrorCode: "RUN_EXPIRED",
          },
        });
        await transaction.monitorState.update({
          where: { monitorId: monitor.id },
          data: {
            health: "UNKNOWN",
            lastScheduledAt: monitor.nextDueAt,
            lastResultAt: monitor.claimedAt,
            failureStreak: 0,
            recoveryStreak: 0,
          },
        });
      } else {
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
      }
      planned.push({
        ...run,
        state: expired ? "EXPIRED" : "PLANNED",
      });
    }
    return planned;
  });
}

export interface PollDueMonitorOptions {
  signal: AbortSignal;
  claim(): Promise<unknown>;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  concurrency?: number;
}

export async function pollDueMonitors(
  options: PollDueMonitorOptions,
): Promise<void> {
  const sleep =
    options.sleep ??
    ((milliseconds, signal) =>
      wait(milliseconds, undefined, { signal }).then(() => undefined));
  const concurrency = options.concurrency ?? 1;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
    throw new RangeError("Scheduler concurrency must be between 1 and 16.");
  }
  while (!options.signal.aborted) {
    await Promise.all(
      Array.from({ length: concurrency }, () => options.claim()),
    );
    try {
      await sleep(SCHEDULER_POLL_INTERVAL_MS, options.signal);
    } catch (error) {
      if (options.signal.aborted) return;
      throw error;
    }
  }
}
