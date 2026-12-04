import { Queue, type JobsOptions } from "bullmq";
import {
  PROBE_JOB_NAME,
  PROBE_QUEUE_NAME,
  type CheckRunJobData,
} from "@pulsewatch/contracts";
import type {
  RunDispatchDelivery,
  RunDispatchEvent,
} from "./outbox-dispatcher.js";

export { PROBE_JOB_NAME, PROBE_QUEUE_NAME };

export interface ProbeQueue {
  add(
    name: string,
    data: CheckRunJobData,
    options: JobsOptions,
  ): Promise<unknown>;
  getJob(id: string): Promise<
    | {
        getState(): Promise<string>;
        remove(): Promise<void>;
      }
    | null
    | undefined
  >;
  clean(
    grace: number,
    limit: number,
    type: "completed" | "failed",
  ): Promise<string[]>;
  trimEvents(maxLength: number): Promise<number>;
  close(): Promise<void>;
}

function runPayload(event: RunDispatchEvent): CheckRunJobData {
  const value = event.payload;
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    typeof value.runId !== "string" ||
    typeof value.workspaceId !== "string" ||
    typeof value.monitorId !== "string" ||
    typeof value.generation !== "number" ||
    !Number.isInteger(value.generation) ||
    value.generation < 1 ||
    typeof value.scheduledAt !== "string" ||
    !Number.isFinite(Date.parse(value.scheduledAt)) ||
    value.runId !== event.aggregateId
  ) {
    throw new Error("INVALID_CHECK_RUN_DISPATCH_PAYLOAD");
  }
  return {
    runId: value.runId,
    workspaceId: value.workspaceId,
    monitorId: value.monitorId,
    generation: value.generation,
    scheduledAt: value.scheduledAt,
  };
}

export function checkRunJobId(runId: string): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      runId,
    )
  ) {
    throw new Error("INVALID_CHECK_RUN_ID");
  }
  return `check-run-${runId.toLowerCase()}`;
}

export function createBullMqRunDelivery(
  queue: ProbeQueue,
): RunDispatchDelivery {
  return async (event) => {
    const payload = runPayload(event);
    const jobId = checkRunJobId(payload.runId);
    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === "completed" || state === "failed") {
        await existing.remove();
      }
    }
    await queue.add(PROBE_JOB_NAME, payload, {
      jobId,
      removeOnComplete: false,
      removeOnFail: false,
    });
  };
}

export function bullMqConnectionFromUrl(redisUrl: string) {
  const url = new URL(redisUrl);
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    throw new Error("INVALID_REDIS_PROTOCOL");
  }
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: url.pathname === "/" ? 0 : Number(url.pathname.slice(1)),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

export function createProbeQueue(redisUrl: string): ProbeQueue {
  return new Queue<CheckRunJobData>(PROBE_QUEUE_NAME, {
    connection: bullMqConnectionFromUrl(redisUrl),
  });
}
