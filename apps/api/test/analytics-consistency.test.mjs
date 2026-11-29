import assert from "node:assert/strict";
import test from "node:test";
import { generateHourlyRollup } from "../dist/metrics/hourly-rollup.js";
import {
  MAX_HISTORICAL_BUCKETS,
  resolveHistoricalRange,
  resolveMetricsWindow,
} from "../dist/metrics/metrics-window.js";
import {
  buildAvailabilityResponse,
  calculateObservedAvailability,
  classifySlotDurations,
} from "../dist/metrics/slot-duration.js";

const minute = 60_000;
const at = (minuteOffset) => new Date(Date.UTC(2026, 0, 1, 0, minuteOffset));

test("UTC metric windows and local labels remain unambiguous across DST fallback", () => {
  const range = resolveMetricsWindow(
    "24h",
    new Date("2026-11-01T07:30:00.000Z"),
  );
  assert.equal(
    range.endsAt.getTime() - range.startsAt.getTime(),
    24 * 60 * minute,
  );

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const first = formatter.format(new Date("2026-11-01T05:30:00.000Z"));
  const second = formatter.format(new Date("2026-11-01T06:30:00.000Z"));
  assert.notEqual(first, second);
  assert.match(first, /GMT-4/u);
  assert.match(second, /GMT-5/u);
});

test("configuration interval changes preserve an exact duration partition", () => {
  const result = classifySlotDurations({ startsAt: at(0), endsAt: at(6) }, [
    { startsAt: at(0), endsAt: at(1), outcome: "SUCCESS" },
    { startsAt: at(1), endsAt: at(2), outcome: "SUCCESS" },
    {
      startsAt: at(2),
      endsAt: at(4),
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
    },
    { startsAt: at(4), endsAt: at(6), outcome: "SUCCESS" },
  ]);

  assert.equal(result.healthyMs, 4 * minute);
  assert.equal(result.failedMs, 2 * minute);
  assert.equal(result.windowMs, result.healthyMs + result.failedMs);
});

test("missing scheduled observations remain unknown instead of healthy", () => {
  const result = classifySlotDurations({ startsAt: at(0), endsAt: at(3) }, [
    { startsAt: at(0), endsAt: at(1), outcome: "SUCCESS" },
    { startsAt: at(1), endsAt: at(2) },
    { startsAt: at(2), endsAt: at(3), outcome: "SUCCESS" },
  ]);
  const report = buildAvailabilityResponse(
    calculateObservedAvailability(result),
  );

  assert.equal(result.unknownMs, minute);
  assert.equal(report.availabilityPercent, 100);
  assert.ok(Math.abs(report.coveragePercent - 66.66666666666666) < 1e-10);
  assert.equal(report.coverageStatus, "INCOMPLETE");
});

test("historical retention accepts the final bucket and rejects one beyond it", () => {
  const now = new Date("2026-07-01T12:30:00.000Z");
  const end = "2026-07-01T12:00:00.000Z";
  const exactStart = new Date(
    new Date(end).getTime() - MAX_HISTORICAL_BUCKETS * 60 * minute,
  ).toISOString();
  assert.equal(
    resolveHistoricalRange(exactStart, end, now).bucketCount,
    MAX_HISTORICAL_BUCKETS,
  );
  assert.throws(() =>
    resolveHistoricalRange(
      new Date(new Date(exactStart).getTime() - 60 * minute).toISOString(),
      end,
      now,
    ),
  );
});

test("hourly rollup totals reproduce the raw slot report", async () => {
  const slots = Array.from({ length: 60 }, (_, index) => ({
    startsAt: at(index),
    endsAt: at(index + 1),
    ...(index < 58
      ? { outcome: "SUCCESS" }
      : index === 58
        ? { outcome: "FAILURE", failureCategory: "ENDPOINT" }
        : {}),
  }));
  const raw = classifySlotDurations({ startsAt: at(0), endsAt: at(60) }, slots);
  let stored;
  await generateHourlyRollup(
    {
      async upsert({ create }) {
        stored = create;
        return create;
      },
    },
    {
      workspaceId: "workspace-1",
      monitorId: "monitor-1",
      bucketStart: at(0),
      healthyMs: raw.healthyMs,
      failedMs: raw.failedMs,
      unknownMs: raw.unknownMs,
      excludedMs: raw.excludedMs,
      latencySumMs: 5_800n,
      latencyCount: 58,
      maxLatencyMs: 200,
      failureCount: 1,
      calculatedAt: at(61),
    },
  );

  assert.equal(stored.healthyMs, raw.healthyMs);
  assert.equal(stored.failedMs, raw.failedMs);
  assert.equal(stored.unknownMs, raw.unknownMs);
  const storedDurations = {
    ...stored,
    eligibleMs: stored.healthyMs + stored.failedMs + stored.unknownMs,
  };
  assert.deepEqual(
    buildAvailabilityResponse(calculateObservedAvailability(storedDurations)),
    buildAvailabilityResponse(calculateObservedAvailability(raw)),
  );
});
