import { EnvironmentValidationError } from "@pulsewatch/config/server";

type Environment = Readonly<Record<string, string | undefined>>;

export interface SchedulerSettings {
  batchSize: number;
  maxPerWorkspace: number;
  concurrency: number;
}

function integerSetting(
  environment: Environment,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
  issues: string[],
): number {
  const raw = environment[key] ?? String(fallback);
  const value = Number(raw);
  if (!/^\d+$/u.test(raw) || value < minimum || value > maximum) {
    issues.push(`${key} must be an integer between ${minimum} and ${maximum}`);
    return fallback;
  }
  return value;
}

export function readSchedulerSettings(environment: Environment) {
  const issues: string[] = [];
  const batchSize = integerSetting(
    environment,
    "SCHEDULER_BATCH_SIZE",
    100,
    1,
    1_000,
    issues,
  );
  const maxPerWorkspace = integerSetting(
    environment,
    "SCHEDULER_MAX_PER_WORKSPACE",
    10,
    1,
    100,
    issues,
  );
  const concurrency = integerSetting(
    environment,
    "SCHEDULER_CONCURRENCY",
    1,
    1,
    16,
    issues,
  );
  if (maxPerWorkspace > batchSize) {
    issues.push(
      "SCHEDULER_MAX_PER_WORKSPACE cannot exceed SCHEDULER_BATCH_SIZE",
    );
  }
  if (issues.length) throw new EnvironmentValidationError(issues);
  return Object.freeze({ batchSize, maxPerWorkspace, concurrency });
}
