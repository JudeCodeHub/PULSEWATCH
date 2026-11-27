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

async function bootstrap() {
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
  try {
    await runOutboxDispatchRole({
      database,
      deliver: createBullMqRunDelivery(queue),
      signal: controller.signal,
      observe: (metrics) =>
        console.info(JSON.stringify({ event: "outbox.backlog", ...metrics })),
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
