import { readApiEnvironment } from "@pulsewatch/config/server";

type Environment = Readonly<Record<string, string | undefined>>;

export interface SchedulerDatabase {
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
}

export interface SchedulerSignalSource {
  once(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

export interface SchedulerProcessOptions {
  environment: Environment;
  createDatabase(connectionString: string): SchedulerDatabase;
  signals?: SchedulerSignalSource;
  log?: (message: string) => void;
}

function waitForShutdown(signals: SchedulerSignalSource): Promise<void> {
  return new Promise((resolve) => {
    const shutdown = () => {
      signals.off("SIGINT", shutdown);
      signals.off("SIGTERM", shutdown);
      resolve();
    };
    signals.once("SIGINT", shutdown);
    signals.once("SIGTERM", shutdown);
  });
}

export async function runScheduler(options: SchedulerProcessOptions) {
  const config = readApiEnvironment(options.environment);
  const database = options.createDatabase(config.databaseUrl);
  await database.$connect();
  options.log?.("PulseWatch scheduler started.");
  try {
    await waitForShutdown(options.signals ?? process);
  } finally {
    await database.$disconnect();
    options.log?.("PulseWatch scheduler stopped.");
  }
}
