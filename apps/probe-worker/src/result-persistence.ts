import {
  publishWorkspaceUpdateHint,
  type DatabaseClient,
} from "@pulsewatch/database";
import type { QueuedProbeResult } from "./queued-probe.js";
import { withCurrentRunLease } from "./run-lease.js";
import { applyEndpointResult } from "./incident-opening.js";

const outcomes = new Set(["SUCCESS", "FAILURE", "SYSTEM_ERROR"]);
const failureCategories = new Set([
  "ENDPOINT",
  "BLOCKED_TARGET",
  "WORKER",
  "LOCAL_INFRASTRUCTURE",
]);
const regionPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const safeErrorPattern = /^[A-Z0-9_]{1,64}$/;

function validateResult(result: QueuedProbeResult) {
  const { observation } = result;
  if (
    !outcomes.has(observation.outcome) ||
    (observation.failureCategory !== null &&
      !failureCategories.has(observation.failureCategory)) ||
    (observation.safeErrorCode !== null &&
      !safeErrorPattern.test(observation.safeErrorCode)) ||
    (observation.statusCode !== null &&
      (!Number.isInteger(observation.statusCode) ||
        observation.statusCode < 100 ||
        observation.statusCode > 599)) ||
    (observation.durationMs !== null &&
      (!Number.isInteger(observation.durationMs) ||
        observation.durationMs < 0)) ||
    !regionPattern.test(observation.region) ||
    !Number.isFinite(observation.startedAt.getTime()) ||
    !Number.isFinite(observation.completedAt.getTime()) ||
    observation.completedAt < observation.startedAt
  ) {
    throw new Error("INVALID_PROBE_RESULT");
  }
}

export async function persistQueuedProbeResult(
  database: Pick<DatabaseClient, "$transaction">,
  result: QueuedProbeResult,
): Promise<boolean> {
  validateResult(result);
  return withCurrentRunLease(database, result.lease, async (transaction) => {
    const run = await transaction.checkRun.findUniqueOrThrow({
      where: { id: result.lease.runId },
      select: {
        workspaceId: true,
        monitorId: true,
        generation: true,
        scheduledAt: true,
      },
    });
    const inserted = await transaction.checkResult.createMany({
      data: [
        {
          runId: result.lease.runId,
          workspaceId: run.workspaceId,
          monitorId: run.monitorId,
          scheduledAt: run.scheduledAt,
          startedAt: result.observation.startedAt,
          completedAt: result.observation.completedAt,
          outcome: result.observation.outcome,
          failureCategory: result.observation.failureCategory,
          statusCode: result.observation.statusCode,
          durationMs: result.observation.durationMs,
          region: result.observation.region,
          safeErrorCode: result.observation.safeErrorCode,
        },
      ],
      skipDuplicates: true,
    });
    if (inserted.count === 0) return false;

    const completed = await transaction.checkRun.updateMany({
      where: {
        id: result.lease.runId,
        fencingToken: result.lease.fencingToken,
        state: "RUNNING",
        completedAt: null,
      },
      data: {
        state: "COMPLETED",
        completedAt: result.observation.completedAt,
        leaseUntil: null,
      },
    });
    if (completed.count !== 1) throw new Error("STALE_RUN_LEASE");

    await applyEndpointResult(transaction, run, result.observation);

    await transaction.monitorState.updateMany({
      where: {
        monitorId: run.monitorId,
        monitor: { generation: run.generation },
        OR: [
          { lastScheduledAt: null },
          { lastScheduledAt: { lt: run.scheduledAt } },
        ],
      },
      data: {
        lastScheduledAt: run.scheduledAt,
        lastResultAt: result.observation.completedAt,
      },
    });
    await publishWorkspaceUpdateHint(transaction, {
      workspaceId: run.workspaceId,
      resource: "monitors",
      resourceId: run.monitorId,
    });
    await publishWorkspaceUpdateHint(transaction, {
      workspaceId: run.workspaceId,
      resource: "incidents",
    });
    return true;
  });
}
