import assert from "node:assert/strict";
import test from "node:test";
import { ManualMonitorTestService } from "../dist/monitors/manual-monitor-test.service.js";

const workspaceId = "22222222-2222-4222-8222-222222222222";
const monitorId = "33333333-3333-4333-8333-333333333333";

function monitor() {
  return {
    url: "https://example.com/health",
    method: "GET",
    timeoutMs: 5_000,
    assertions: { acceptedStatusRanges: [{ from: 200, to: 299 }] },
    maxLatencyMs: 1_000,
    secret: null,
  };
}

test("manual test uses the safe classified connector without database writes", async () => {
  let input;
  const database = {
    db: {
      monitor: { findFirst: async () => monitor() },
    },
  };
  const throttle = {
    claimCooldown: async () => ({ allowed: true, retryAfter: 30 }),
  };
  const service = new ManualMonitorTestService(database, throttle);
  const testedAt = new Date("2026-01-01T00:00:00.000Z");
  const result = await service.testNow(workspaceId, monitorId, {
    now: () => testedAt,
    execute: async (value) => {
      input = value;
      return {
        outcome: "SUCCESS",
        failureCategory: null,
        safeErrorCode: null,
        statusCode: 204,
        durationMs: 42,
      };
    },
  });

  assert.equal(input.url, "https://example.com/health");
  assert.deepEqual(input.acceptedStatusRanges, [{ from: 200, to: 299 }]);
  assert.deepEqual(result, {
    outcome: "SUCCESS",
    failureCategory: null,
    safeErrorCode: null,
    statusCode: 204,
    durationMs: 42,
    testedAt,
  });
  assert.deepEqual(Object.keys(database.db), ["monitor"]);
});

test("manual test enforces the per-monitor cooldown before execution", async () => {
  let reads = 0;
  const service = new ManualMonitorTestService(
    {
      db: {
        monitor: { findFirst: async () => void (reads += 1) },
      },
    },
    {
      claimCooldown: async () => ({ allowed: false, retryAfter: 17 }),
    },
  );
  await assert.rejects(
    service.testNow(workspaceId, monitorId),
    (error) =>
      error.getStatus() === 429 && error.getResponse().retryAfter === 17,
  );
  assert.equal(reads, 0);
});
