import assert from "node:assert/strict";
import test from "node:test";
import { calculateLatencyStatistics } from "../dist/metrics/latency-statistics.js";

test("latency percentiles use successful eligible raw checks only", () => {
  const samples = Array.from({ length: 20 }, (_, index) => ({
    outcome: "SUCCESS",
    durationMs: (index + 1) * 10,
    eligible: true,
  }));
  samples.push(
    { outcome: "FAILURE", durationMs: 5, eligible: true },
    { outcome: "SUCCESS", durationMs: 1, eligible: false },
    { outcome: "SYSTEM_ERROR", durationMs: 2, eligible: true },
  );

  const result = calculateLatencyStatistics(samples);

  assert.deepEqual(result, {
    p50Ms: 100,
    p95Ms: 190,
    sampleCount: 20,
    failureCount: 1,
  });
});

test("latency statistics expose empty samples and count eligible failures", () => {
  const result = calculateLatencyStatistics([
    { outcome: "FAILURE", durationMs: 250, eligible: true },
    { outcome: "FAILURE", durationMs: null, eligible: true },
    { outcome: "FAILURE", durationMs: 100, eligible: false },
    { outcome: "SUCCESS", durationMs: null, eligible: true },
  ]);

  assert.deepEqual(result, {
    p50Ms: null,
    p95Ms: null,
    sampleCount: 0,
    failureCount: 2,
  });
});
