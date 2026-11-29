import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCheckHistoryCursor,
  encodeCheckHistoryCursor,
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
