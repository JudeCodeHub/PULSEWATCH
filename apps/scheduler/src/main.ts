import { loadEnvFile } from "node:process";
import { EnvironmentValidationError } from "@pulsewatch/config/server";
import { createDatabaseClient } from "@pulsewatch/database";
import { runScheduler } from "./scheduler-process.js";
import { planDueRuns, pollDueMonitors } from "./due-monitor-claimer.js";
import { reconcileIncompleteRuns } from "./run-reconciler.js";
import {
  RAW_CHECK_RETENTION_POLL_INTERVAL_MS,
  retainRawChecks,
} from "./raw-check-retention.js";
import {
  HISTORICAL_RETENTION_POLL_INTERVAL_MS,
  retainHistoricalRecords,
} from "./historical-retention.js";
import {
  CREDENTIAL_RETENTION_POLL_INTERVAL_MS,
  retainExpiredCredentials,
} from "./credential-retention.js";
import {
  WORKSPACE_PURGE_POLL_INTERVAL_MS,
  purgeTombstonedWorkspaces,
} from "./workspace-purge.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function installShutdownWatchdog() {
  let armed = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      if (armed) return;
      armed = true;
      setTimeout(() => {
        console.error(
          `Scheduler graceful shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms; forcing exit.`,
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
      throw new Error("Unable to load scheduler environment file.", {
        cause: error,
      });
    }
  }
  let lastRetentionRunAt = 0;
  let lastHistoricalRetentionRunAt = 0;
  let lastCredentialRetentionRunAt = 0;
  let lastWorkspacePurgeRunAt = 0;
  await runScheduler({
    environment: process.env,
    createDatabase: createDatabaseClient,
    signals: process,
    log: (message) => console.info(message),
    poll: (database, signal, settings) =>
      pollDueMonitors({
        signal,
        concurrency: settings.concurrency,
        claim: async () => {
          await reconcileIncompleteRuns(database, settings.batchSize);
          await planDueRuns(
            database,
            settings.batchSize,
            settings.maxPerWorkspace,
          );
          const now = Date.now();
          if (
            now - lastRetentionRunAt >=
            RAW_CHECK_RETENTION_POLL_INTERVAL_MS
          ) {
            lastRetentionRunAt = now;
            await retainRawChecks(database, settings.batchSize);
          }
          if (
            now - lastHistoricalRetentionRunAt >=
            HISTORICAL_RETENTION_POLL_INTERVAL_MS
          ) {
            lastHistoricalRetentionRunAt = now;
            await retainHistoricalRecords(database, settings.batchSize);
          }
          if (
            now - lastCredentialRetentionRunAt >=
            CREDENTIAL_RETENTION_POLL_INTERVAL_MS
          ) {
            lastCredentialRetentionRunAt = now;
            await retainExpiredCredentials(database, settings.batchSize);
          }
          if (
            now - lastWorkspacePurgeRunAt >=
            WORKSPACE_PURGE_POLL_INTERVAL_MS
          ) {
            lastWorkspacePurgeRunAt = now;
            await purgeTombstonedWorkspaces(database);
          }
        },
      }),
  });
}

bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof EnvironmentValidationError
      ? error.message
      : "Scheduler startup failed. Check service configuration and availability.",
  );
  process.exitCode = 1;
});
