const HOUR_MS = 60 * 60 * 1_000;

export interface HourlyRollupValues {
  workspaceId: string;
  monitorId: string;
  bucketStart: Date;
  healthyMs: number;
  failedMs: number;
  unknownMs: number;
  excludedMs: number;
  latencySumMs: bigint;
  latencyCount: number;
  maxLatencyMs: number | null;
  failureCount: number;
  calculatedAt: Date;
}

export interface HourlyRollupStore {
  upsert(input: {
    where: { monitorId_bucketStart: { monitorId: string; bucketStart: Date } };
    create: HourlyRollupValues;
    update: Omit<
      HourlyRollupValues,
      "workspaceId" | "monitorId" | "bucketStart"
    >;
  }): Promise<unknown>;
}

export async function generateHourlyRollup(
  store: HourlyRollupStore,
  values: HourlyRollupValues,
) {
  const bucketStart = values.bucketStart.getTime();
  if (!Number.isFinite(bucketStart) || bucketStart % HOUR_MS !== 0) {
    throw new RangeError("Hourly rollup bucket must start on a UTC hour.");
  }

  const durationTotal =
    values.healthyMs + values.failedMs + values.unknownMs + values.excludedMs;
  if (durationTotal !== HOUR_MS) {
    throw new RangeError(
      "Hourly rollup durations must cover exactly one hour.",
    );
  }

  const numericValues = [
    values.healthyMs,
    values.failedMs,
    values.unknownMs,
    values.excludedMs,
    values.latencyCount,
    values.failureCount,
    ...(values.maxLatencyMs === null ? [] : [values.maxLatencyMs]),
  ];
  if (numericValues.some((value) => !Number.isInteger(value) || value < 0)) {
    throw new RangeError("Hourly rollup totals must be non-negative integers.");
  }
  if (values.latencySumMs < 0n) {
    throw new RangeError("Hourly latency sum must be non-negative.");
  }

  const update = {
    healthyMs: values.healthyMs,
    failedMs: values.failedMs,
    unknownMs: values.unknownMs,
    excludedMs: values.excludedMs,
    latencySumMs: values.latencySumMs,
    latencyCount: values.latencyCount,
    maxLatencyMs: values.maxLatencyMs,
    failureCount: values.failureCount,
    calculatedAt: values.calculatedAt,
  };
  return store.upsert({
    where: {
      monitorId_bucketStart: {
        monitorId: values.monitorId,
        bucketStart: values.bucketStart,
      },
    },
    create: values,
    update,
  });
}
