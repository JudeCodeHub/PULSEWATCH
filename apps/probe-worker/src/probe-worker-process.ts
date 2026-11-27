import { readApiEnvironment } from "@pulsewatch/config/server";
import type { DatabaseClient } from "@pulsewatch/database";
import { readProbeWorkerSettings } from "./worker-settings.js";

type Environment = Readonly<Record<string, string | undefined>>;

export interface ReadinessQueue {
  waitUntilReady(): Promise<unknown>;
  close(): Promise<void>;
}

export interface ProbeWorkerRuntime {
  waitUntilReady(): Promise<unknown>;
  run(): Promise<void>;
  close(): Promise<void>;
}

type ProbeDatabase = Pick<
  DatabaseClient,
  "$connect" | "$disconnect" | "$queryRaw" | "$transaction" | "checkRun"
>;

export interface SignalSource {
  once(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

export async function runProbeWorker(options: {
  environment: Environment;
  createDatabase(url: string): ProbeDatabase;
  createQueue(redisUrl: string): ReadinessQueue;
  createWorker(
    redisUrl: string,
    concurrency: number,
    database: ProbeDatabase,
  ): ProbeWorkerRuntime;
  signals?: SignalSource;
  log?: (message: string) => void;
}): Promise<void> {
  const config = readApiEnvironment(options.environment);
  const settings = readProbeWorkerSettings(options.environment);
  const database = options.createDatabase(config.databaseUrl);
  const queue = options.createQueue(config.redisUrl);
  const worker = options.createWorker(
    config.redisUrl,
    settings.concurrency,
    database,
  );
  const signals = options.signals ?? process;
  let stop = () => {};
  const shutdown = new Promise<void>((resolve) => {
    stop = () => resolve();
    signals.once("SIGINT", stop);
    signals.once("SIGTERM", stop);
  });
  let running: Promise<void> | undefined;
  try {
    await database.$connect();
    await database.$queryRaw`SELECT 1`;
    await queue.waitUntilReady();
    await worker.waitUntilReady();
    running = worker.run();
    options.log?.("PulseWatch probe worker ready.");
    await Promise.race([shutdown, running]);
  } finally {
    signals.off("SIGINT", stop);
    signals.off("SIGTERM", stop);
    await worker.close().catch(() => undefined);
    await running?.catch(() => undefined);
    await queue.close().catch(() => undefined);
    await database.$disconnect().catch(() => undefined);
    options.log?.("PulseWatch probe worker stopped.");
  }
}
