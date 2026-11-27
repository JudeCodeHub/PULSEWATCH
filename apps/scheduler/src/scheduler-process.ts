import { readApiEnvironment } from "@pulsewatch/config/server";
import type { DatabaseClient } from "@pulsewatch/database";
import {
  readSchedulerSettings,
  type SchedulerSettings,
} from "./scheduler-settings.js";

type Environment = Readonly<Record<string, string | undefined>>;

export type SchedulerDatabase = Pick<
  DatabaseClient,
  "$connect" | "$disconnect" | "$transaction"
>;

export interface SchedulerSignalSource {
  once(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

export interface SchedulerProcessOptions {
  environment: Environment;
  createDatabase(connectionString: string): SchedulerDatabase;
  signals?: SchedulerSignalSource;
  log?: (message: string) => void;
  poll?: (
    database: SchedulerDatabase,
    signal: AbortSignal,
    settings: SchedulerSettings,
  ) => Promise<void>;
}

function waitForShutdown(signals: SchedulerSignalSource) {
  let shutdown = () => {};
  const promise = new Promise<void>((resolve) => {
    shutdown = () => {
      signals.off("SIGINT", shutdown);
      signals.off("SIGTERM", shutdown);
      resolve();
    };
    signals.once("SIGINT", shutdown);
    signals.once("SIGTERM", shutdown);
  });
  return {
    promise,
    cleanup: () => {
      signals.off("SIGINT", shutdown);
      signals.off("SIGTERM", shutdown);
    },
  };
}

export async function runScheduler(options: SchedulerProcessOptions) {
  const config = readApiEnvironment(options.environment);
  const settings = readSchedulerSettings(options.environment);
  const database = options.createDatabase(config.databaseUrl);
  await database.$connect();
  options.log?.("PulseWatch scheduler started.");
  const controller = new AbortController();
  const shutdown = waitForShutdown(options.signals ?? process);
  try {
    if (!options.poll) {
      await shutdown.promise;
    } else {
      const polling = options.poll(database, controller.signal, settings);
      const stoppedBy = await Promise.race([
        shutdown.promise.then(() => "signal" as const),
        polling.then(() => "poller" as const),
      ]);
      if (stoppedBy === "poller" && !controller.signal.aborted) {
        throw new Error("Scheduler poller stopped unexpectedly.");
      }
      controller.abort();
      await polling;
    }
  } finally {
    controller.abort();
    shutdown.cleanup();
    await database.$disconnect();
    options.log?.("PulseWatch scheduler stopped.");
  }
}
