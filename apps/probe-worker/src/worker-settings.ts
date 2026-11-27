import { EnvironmentValidationError } from "@pulsewatch/config/server";

type Environment = Readonly<Record<string, string | undefined>>;

export function readProbeWorkerSettings(environment: Environment) {
  const raw = environment.PROBE_WORKER_CONCURRENCY ?? "10";
  const concurrency = Number(raw);
  if (!/^\d+$/u.test(raw) || concurrency < 1 || concurrency > 100) {
    throw new EnvironmentValidationError([
      "PROBE_WORKER_CONCURRENCY must be an integer between 1 and 100",
    ]);
  }
  const region = environment.PROBE_REGION ?? "local";
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/u.test(region)) {
    throw new EnvironmentValidationError([
      "PROBE_REGION must be a lowercase region identifier",
    ]);
  }
  return Object.freeze({ concurrency, region });
}
