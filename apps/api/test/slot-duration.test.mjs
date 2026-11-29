import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyExpectedSlot,
  classifySlotDurations,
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
