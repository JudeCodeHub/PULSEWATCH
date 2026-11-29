import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAvailabilityResponse,
  calculateObservedAvailability,
  classifyExpectedSlot,
  classifySlotDurations,
  classifySlotDurationsWithExclusions,
} from "../dist/metrics/slot-duration.js";

const at = (minute) => new Date(Date.UTC(2026, 0, 1, 0, minute));

test("slot categories partition the reporting window without gaps", () => {
  const result = classifySlotDurations({ startsAt: at(0), endsAt: at(4) }, [
    { startsAt: at(0), endsAt: at(1), outcome: "SUCCESS" },
    {
      startsAt: at(1),
      endsAt: at(2),
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
    },
    {
      startsAt: at(2),
      endsAt: at(3),
      outcome: "SYSTEM_ERROR",
      failureCategory: "WORKER",
    },
    {
      startsAt: at(3),
      endsAt: at(4),
      outcome: "SUCCESS",
      excluded: true,
    },
  ]);
  assert.equal(result.windowMs, 4 * 60_000);
  assert.equal(result.healthyMs, 60_000);
  assert.equal(result.failedMs, 60_000);
  assert.equal(result.unknownMs, 60_000);
  assert.equal(result.excludedMs, 60_000);
  assert.equal(result.eligibleMs, 3 * 60_000);
  assert.equal(
    result.healthyMs + result.failedMs + result.unknownMs + result.excludedMs,
    result.windowMs,
  );
});

test("missing, skipped, blocked, and infrastructure results are unknown", () => {
  assert.equal(
    classifyExpectedSlot({ startsAt: at(0), endsAt: at(1) }),
    "UNKNOWN",
  );
  assert.equal(
    classifyExpectedSlot({
      startsAt: at(0),
      endsAt: at(1),
      outcome: "SKIPPED",
    }),
    "UNKNOWN",
  );
  assert.equal(
    classifyExpectedSlot({
      startsAt: at(0),
      endsAt: at(1),
      outcome: "FAILURE",
      failureCategory: "BLOCKED_TARGET",
    }),
    "UNKNOWN",
  );
});

test("gaps, overlaps, and incomplete coverage are rejected", () => {
  assert.throws(() =>
    classifySlotDurations({ startsAt: at(0), endsAt: at(2) }, [
      { startsAt: at(0), endsAt: at(1), outcome: "SUCCESS" },
    ]),
  );
  assert.throws(() =>
    classifySlotDurations({ startsAt: at(0), endsAt: at(2) }, [
      { startsAt: at(0), endsAt: at(1), outcome: "SUCCESS" },
      { startsAt: at(0), endsAt: at(2), outcome: "SUCCESS" },
    ]),
  );
  assert.throws(() =>
    classifySlotDurations({ startsAt: at(0), endsAt: at(2) }, [
      { startsAt: at(1), endsAt: at(2), outcome: "SUCCESS" },
    ]),
  );
});

test("observed availability and coverage exclude unknown time from success", () => {
  const metrics = calculateObservedAvailability({
    healthyMs: 58 * 60_000,
    failedMs: 60_000,
    unknownMs: 60_000,
    eligibleMs: 60 * 60_000,
  });

  assert.equal(metrics.observedMs, 59 * 60_000);
  assert.equal(metrics.availabilityPercent?.toFixed(2), "98.31");
  assert.equal(metrics.coveragePercent?.toFixed(2), "98.33");
  assert.notEqual(metrics.availabilityPercent, metrics.coveragePercent);
});

test("availability uses failures while coverage reveals unknown duration", () => {
  const metrics = calculateObservedAvailability({
    healthyMs: 0,
    failedMs: 60_000,
    unknownMs: 60_000,
    eligibleMs: 120_000,
  });

  assert.equal(metrics.availabilityPercent, 0);
  assert.equal(metrics.coveragePercent, 50);
});

test("overlapping pause and maintenance intervals are unioned at exact boundaries", () => {
  const result = classifySlotDurationsWithExclusions(
    { startsAt: at(0), endsAt: at(10) },
    [{ startsAt: at(0), endsAt: at(10), outcome: "SUCCESS" }],
    [
      { startsAt: at(2), endsAt: at(6) },
      { startsAt: at(4), endsAt: at(8) },
    ],
  );

  assert.equal(result.healthyMs, 4 * 60_000);
  assert.equal(result.excludedMs, 6 * 60_000);
  assert.equal(result.eligibleMs, 4 * 60_000);
  assert.deepEqual(
    result.slots.map((slot) => [
      slot.startsAt.toISOString(),
      slot.endsAt.toISOString(),
      slot.category,
    ]),
    [
      [at(0).toISOString(), at(2).toISOString(), "HEALTHY"],
      [at(2).toISOString(), at(8).toISOString(), "EXCLUDED"],
      [at(8).toISOString(), at(10).toISOString(), "HEALTHY"],
    ],
  );
});

test("exclusions are clipped to the requested reporting window", () => {
  const result = classifySlotDurationsWithExclusions(
    { startsAt: at(2), endsAt: at(6) },
    [{ startsAt: at(2), endsAt: at(6), outcome: "SUCCESS" }],
    [{ startsAt: at(0), endsAt: at(3) }],
  );

  assert.equal(result.excludedMs, 60_000);
  assert.equal(result.healthyMs, 3 * 60_000);
});

test("unknown-only observations return N/A availability and incomplete coverage", () => {
  const response = buildAvailabilityResponse(
    calculateObservedAvailability({
      healthyMs: 0,
      failedMs: 0,
      unknownMs: 60_000,
      eligibleMs: 60_000,
    }),
  );

  assert.deepEqual(response, {
    availabilityPercent: "N/A",
    coveragePercent: 0,
    coverageStatus: "INCOMPLETE",
  });
});

test("fully excluded windows return an explicit no-data response", () => {
  const response = buildAvailabilityResponse(
    calculateObservedAvailability({
      healthyMs: 0,
      failedMs: 0,
      unknownMs: 0,
      eligibleMs: 0,
    }),
  );

  assert.deepEqual(response, {
    availabilityPercent: "N/A",
    coveragePercent: "N/A",
    coverageStatus: "NO_DATA",
  });
});

test("coverage at the 95 percent threshold is complete", () => {
  const response = buildAvailabilityResponse(
    calculateObservedAvailability({
      healthyMs: 95,
      failedMs: 0,
      unknownMs: 5,
      eligibleMs: 100,
    }),
  );

  assert.equal(response.coveragePercent, 95);
  assert.equal(response.coverageStatus, "COMPLETE");
});
