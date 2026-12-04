import { loadEnvFile } from "node:process";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";
import { createDatabaseClient } from "@pulsewatch/database";
import { runNotificationWorker } from "./notification-worker-process.js";
import {
  createLocalEmailProvider,
  processClaimedEmailDelivery,
} from "./email-delivery.js";
import { processClaimedWebhookDelivery } from "./webhook-delivery.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function installShutdownWatchdog() {
  let armed = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      if (armed) return;
      armed = true;
      setTimeout(() => {
        console.error(
          `Notification worker graceful shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms; forcing exit.`,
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
      throw error;
    }
  }
  const config = readApiEnvironment(process.env);
  const database = createDatabaseClient(config.databaseUrl);
  const emailProvider = createLocalEmailProvider({
    host: process.env.SMTP_HOST ?? "127.0.0.1",
    port: Number(process.env.SMTP_PORT ?? "1025"),
    from: process.env.EMAIL_FROM ?? "no-reply@pulsewatch.local",
  });
  try {
    await runNotificationWorker({
      database,
      signals: process,
      log: (message) => console.info(message),
      processDelivery: async (claim) => {
        const destination = await database.alertDestination.findFirst({
          where: {
            id: claim.destinationId,
            workspaceId: claim.workspaceId,
          },
          select: { type: true },
        });
        if (!destination) throw new Error("DESTINATION_NOT_FOUND");
        if (destination.type === "EMAIL") {
          await processClaimedEmailDelivery(database, claim, emailProvider, {
            webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
          });
          return;
        }
        await processClaimedWebhookDelivery(database, claim);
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
