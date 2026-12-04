import { loadEnvFile } from "node:process";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";
import { createDatabaseClient } from "@pulsewatch/database";
import {
  createBullMqRunDelivery,
  createProbeQueue,
} from "./bullmq-dispatch.js";
import { runOutboxDispatchRole } from "./outbox-process.js";
import {
  QUEUE_OUTBOX_HOUSEKEEPING_POLL_INTERVAL_MS,
  cleanProbeQueue,
  retainOutboxEvents,
} from "./queue-outbox-housekeeping.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function installShutdownWatchdog() {
  let armed = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      if (armed) return;
      armed = true;
      setTimeout(() => {
        console.error(
          `Outbox dispatcher graceful shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms; forcing exit.`,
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
      throw new Error("Unable to load outbox environment file.", {
        cause: error,
      });
    }
  }
  const config = readApiEnvironment(process.env);
  const database = createDatabaseClient(config.databaseUrl);
  const queue = createProbeQueue(config.redisUrl);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await database.$connect();
  let lastHousekeepingRunAt = 0;
  try {
    await runOutboxDispatchRole({
      database,
      deliver: createBullMqRunDelivery(queue),
      signal: controller.signal,
      observe: async (metrics) => {
        console.info(JSON.stringify({ event: "outbox.backlog", ...metrics }));
        const now = Date.now();
        if (
          now - lastHousekeepingRunAt >=
          QUEUE_OUTBOX_HOUSEKEEPING_POLL_INTERVAL_MS
        ) {
          lastHousekeepingRunAt = now;
          await retainOutboxEvents(database);
          await cleanProbeQueue(queue);
        }
      },
    });
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await queue.close();
    await database.$disconnect();
  }
}

bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof EnvironmentValidationError
      ? error.message
      : "Outbox dispatcher failed. Check database and queue availability.",
  );
  process.exitCode = 1;
});
