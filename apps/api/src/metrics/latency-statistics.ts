export interface RawCheckLatencySample {
  outcome: "SUCCESS" | "FAILURE" | "SYSTEM_ERROR" | "SKIPPED";
  durationMs: number | null;
  eligible: boolean;
}

export interface LatencyStatistics {
  p50Ms: number | null;
  p95Ms: number | null;
  sampleCount: number;
  failureCount: number;
}

function nearestRank(sortedValues: readonly number[], percentile: number) {
  if (sortedValues.length === 0) return null;
  const index = Math.ceil((percentile / 100) * sortedValues.length) - 1;
  return sortedValues[index]!;
}

export function calculateLatencyStatistics(
  samples: readonly RawCheckLatencySample[],
): LatencyStatistics {
  const eligibleSamples = samples.filter((sample) => sample.eligible);
  const successfulDurations = eligibleSamples
    .filter(
      (sample): sample is RawCheckLatencySample & { durationMs: number } =>
        sample.outcome === "SUCCESS" &&
        sample.durationMs !== null &&
        Number.isFinite(sample.durationMs) &&
        sample.durationMs >= 0,
    )
    .map((sample) => sample.durationMs)
    .sort((left, right) => left - right);

  return {
    p50Ms: nearestRank(successfulDurations, 50),
    p95Ms: nearestRank(successfulDurations, 95),
    sampleCount: successfulDurations.length,
    failureCount: eligibleSamples.filter(
      (sample) => sample.outcome === "FAILURE",
    ).length,
  };
}
