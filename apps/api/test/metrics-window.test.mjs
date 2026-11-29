import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCheckHistoryCursor,
  encodeCheckHistoryCursor,
  MAX_HISTORICAL_BUCKETS,
  resolveHistoricalRange,
  resolveMetricsWindow,
} from "../dist/metrics/metrics-window.js";

test("supported metrics windows use exact completed UTC hours", () => {
  const now = new Date("2026-03-08T07:37:22.000Z");
  assert.deepEqual(resolveMetricsWindow("24h", now), {
    startsAt: new Date("2026-03-07T07:00:00.000Z"),
    endsAt: new Date("2026-03-08T07:00:00.000Z"),
  });
  assert.equal(
    resolveMetricsWindow("7d", now).startsAt.toISOString(),
    "2026-03-01T07:00:00.000Z",
  );
  assert.equal(
    resolveMetricsWindow("30d", now).startsAt.toISOString(),
    "2026-02-06T07:00:00.000Z",
  );
});

test("check-history cursors preserve timestamp and stable tie-breaker", () => {
  const cursor = {
    scheduledAt: new Date("2026-11-29T12:00:00.000Z"),
    id: "00000000-0000-4000-8000-000000000123",
  };
  assert.deepEqual(
    decodeCheckHistoryCursor(encodeCheckHistoryCursor(cursor)),
    cursor,
  );
  assert.throws(() => decodeCheckHistoryCursor("invalid"));
});

test("historical ranges enforce completed hourly buckets and retention bounds", () => {
  const now = new Date("2026-07-01T12:30:00.000Z");
  const range = resolveHistoricalRange(
    "2026-06-01T12:00:00.000Z",
    "2026-07-01T12:00:00.000Z",
    now,
  );
  assert.equal(range.bucketCount, 30 * 24);
  assert.equal(MAX_HISTORICAL_BUCKETS, 180 * 24);

  assert.throws(() =>
    resolveHistoricalRange(
      "2025-12-01T00:00:00.000Z",
      "2026-07-01T12:00:00.000Z",
      now,
    ),
  );
  assert.throws(() =>
    resolveHistoricalRange(
      "2026-07-01T11:00:00.000Z",
      "2026-07-01T13:00:00.000Z",
      now,
    ),
  );
});
