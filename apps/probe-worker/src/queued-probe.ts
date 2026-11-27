import {
  decryptMonitorHeaders,
  runClassifiedProbe,
  type ClassifiedProbeInput,
  type ClassifiedProbeResult,
  type MonitorSecretKeyring,
} from "@pulsewatch/api/probe";
import type { CheckRunJobData } from "@pulsewatch/contracts";
import type { DatabaseClient } from "@pulsewatch/database";
import { acquireRunLease, type RunLease } from "./run-lease.js";

interface Assertions {
  acceptedStatusRanges: Array<{ from: number; to: number }>;
}

export interface QueuedProbeResult {
  kind: "RESULT";
  lease: RunLease;
  observation: ClassifiedProbeResult & {
    region: string;
    startedAt: Date;
    completedAt: Date;
  };
}

export interface IgnoredProbeResult {
  kind: "IGNORED";
}

function assertions(value: unknown): Assertions {
  if (
    typeof value !== "object" ||
    value === null ||
    !("acceptedStatusRanges" in value) ||
    !Array.isArray(value.acceptedStatusRanges)
  ) {
    throw new Error("INVALID_MONITOR_ASSERTIONS");
  }
  return value as unknown as Assertions;
}

export async function executeQueuedProbe(
  database: Pick<DatabaseClient, "$transaction" | "checkRun">,
  job: CheckRunJobData,
  options: { region: string; keyring: MonitorSecretKeyring },
  dependencies: {
    acquire?: typeof acquireRunLease;
    execute?: (input: ClassifiedProbeInput) => Promise<ClassifiedProbeResult>;
    now?: () => Date;
  } = {},
): Promise<QueuedProbeResult | IgnoredProbeResult> {
  const acquire = dependencies.acquire ?? acquireRunLease;
  const lease = await acquire(database, job.runId);
  if (!lease) return { kind: "IGNORED" };
  const now = dependencies.now ?? (() => new Date());

  const run = await database.checkRun.findFirst({
    where: {
      id: job.runId,
      workspaceId: job.workspaceId,
      monitorId: job.monitorId,
      generation: job.generation,
      state: "RUNNING",
      fencingToken: lease.fencingToken,
      leaseUntil: { gt: now() },
      completedAt: null,
    },
    select: {
      monitor: {
        select: {
          url: true,
          method: true,
          timeoutMs: true,
          assertions: true,
          maxLatencyMs: true,
          secret: {
            select: { encryptedHeaders: true, keyVersion: true },
          },
        },
      },
    },
  });
  if (!run) return { kind: "IGNORED" };
  const headers = run.monitor.secret
    ? decryptMonitorHeaders(
        run.monitor.secret.encryptedHeaders,
        run.monitor.secret.keyVersion,
        `${job.workspaceId}:${job.monitorId}`,
        options.keyring,
      )
    : {};
  const input: ClassifiedProbeInput = {
    url: run.monitor.url,
    method: run.monitor.method,
    timeoutMs: run.monitor.timeoutMs,
    headers: { ...headers },
    acceptedStatusRanges: assertions(run.monitor.assertions)
      .acceptedStatusRanges,
    maxLatencyMs: run.monitor.maxLatencyMs,
  };
  const startedAt = now();
  const result = await (dependencies.execute ?? runClassifiedProbe)(input);
  const completedAt = now();
  return {
    kind: "RESULT",
    lease,
    observation: {
      ...result,
      region: options.region,
      startedAt,
      completedAt,
    },
  };
}
