import { loadEnvFile } from "node:process";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";
import { createDatabaseClient } from "@pulsewatch/database";
import { runNotificationWorker } from "./notification-worker-process.js";

async function bootstrap() {
  try {
    loadEnvFile(new URL("../.env", import.meta.url));
  } catch (error: unknown) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw error;
    }
  }
  const config = readApiEnvironment(process.env);
  const database = createDatabaseClient(config.databaseUrl);
  try {
    await runNotificationWorker({
      database,
      signals: process,
      log: (message) => console.info(message),
      processDelivery: async () => {
        throw new Error(
          "Notification delivery adapters are not configured yet.",
        );
      },
    });
  } finally {
    await database.$disconnect();
  }
}

bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof EnvironmentValidationError
      ? error.message
      : "Notification worker failed. Check database availability.",
  );
  process.exitCode = 1;
});
