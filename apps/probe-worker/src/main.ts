import { loadEnvFile } from "node:process";
import { Queue, Worker } from "bullmq";
import { PROBE_QUEUE_NAME, type CheckRunJobData } from "@pulsewatch/contracts";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";
import { createDatabaseClient } from "@pulsewatch/database";
import { loadMonitorSecretKeyring } from "@pulsewatch/api/probe";
import { runProbeWorker } from "./probe-worker-process.js";
import { executeQueuedProbe } from "./queued-probe.js";
import { persistQueuedProbeResult } from "./result-persistence.js";

function redisConnection(redisUrl: string) {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: url.pathname === "/" ? 0 : Number(url.pathname.slice(1)),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

const SHUTDOWN_TIMEOUT_MS = 10_000;

function installShutdownWatchdog() {
  let armed = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      if (armed) return;
      armed = true;
      setTimeout(() => {
        console.error(
          `Probe worker graceful shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms; forcing exit.`,
        );
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
    });
  }
}

async function bootstrap() {
  installShutdownWatchdog();
  try {
    loadEnvFile(new URL("../.env", import.meta.url));
  } catch (error: unknown) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw new Error("Unable to load probe-worker environment file.", {
        cause: error,
      });
    }
  }
  const config = readApiEnvironment(process.env);
  const keyring = loadMonitorSecretKeyring(process.env);
  const region = process.env.PROBE_REGION ?? "local";
  await runProbeWorker({
    environment: process.env,
    createDatabase: createDatabaseClient,
    createQueue: () =>
      new Queue(PROBE_QUEUE_NAME, {
        connection: redisConnection(config.redisUrl),
      }),
    createWorker: (_redisUrl, concurrency, database) =>
      new Worker<CheckRunJobData>(
        PROBE_QUEUE_NAME,
        async (job) => {
          const result = await executeQueuedProbe(database, job.data, {
            region,
            keyring,
          });
          if (result.kind === "IGNORED") return result;
          const persisted = await persistQueuedProbeResult(database, result);
          return {
            kind: "RESULT" as const,
            persisted,
            outcome: result.observation.outcome,
          };
        },
        {
          connection: redisConnection(config.redisUrl),
          concurrency,
          autorun: false,
        },
      ),
    signals: process,
    log: (message) => console.info(message),
  });
}

bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof EnvironmentValidationError
      ? error.message
      : "Probe worker failed. Check database and queue availability.",
  );
  process.exitCode = 1;
});
