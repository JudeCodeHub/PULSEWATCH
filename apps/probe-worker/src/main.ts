import { loadEnvFile } from "node:process";
import { Queue, Worker } from "bullmq";
import { PROBE_QUEUE_NAME, type CheckRunJobData } from "@pulsewatch/contracts";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";
import { createDatabaseClient } from "@pulsewatch/database";
import { runProbeWorker } from "./probe-worker-process.js";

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

async function bootstrap() {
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
  await runProbeWorker({
    environment: process.env,
    createDatabase: createDatabaseClient,
    createQueue: () =>
      new Queue(PROBE_QUEUE_NAME, {
        connection: redisConnection(config.redisUrl),
      }),
    createWorker: (_redisUrl, concurrency) =>
      new Worker<CheckRunJobData>(
        PROBE_QUEUE_NAME,
        async () => {
          throw new Error("PROBE_EXECUTION_NOT_AVAILABLE");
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
