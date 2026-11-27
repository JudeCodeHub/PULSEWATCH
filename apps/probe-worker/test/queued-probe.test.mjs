import assert from "node:assert/strict";
import test from "node:test";
import { executeQueuedProbe } from "../dist/queued-probe.js";

test("queued job executes through the shared safe probe path", async () => {
  const job = {
    runId: "11111111-1111-4111-8111-111111111111",
    workspaceId: "22222222-2222-4222-8222-222222222222",
    monitorId: "33333333-3333-4333-8333-333333333333",
    generation: 4,
    scheduledAt: "2026-11-27T00:00:00.000Z",
  };
  const lease = {
    runId: job.runId,
    fencingToken: 9n,
    leaseUntil: new Date("2026-11-27T00:00:20.000Z"),
    timeoutMs: 10_000,
    attemptCount: 1,
  };
  let input;
  const times = [
    new Date("2026-11-27T00:00:01.000Z"),
    new Date("2026-11-27T00:00:02.000Z"),
    new Date("2026-11-27T00:00:03.000Z"),
  ];
  const result = await executeQueuedProbe(
    {
      $transaction: async () => assert.fail("unexpected real lease"),
      checkRun: {
        findFirst: async () => ({
          monitor: {
            url: "https://api.example.com/health",
            method: "GET",
            timeoutMs: 10_000,
            assertions: { acceptedStatusRanges: [{ from: 200, to: 299 }] },
            maxLatencyMs: 500,
            secret: null,
          },
        }),
      },
    },
    job,
    { region: "us-east-1", keyring: { activeVersion: 1, keys: {} } },
    {
      acquire: async () => lease,
      now: () => times.shift(),
      execute: async (received) => {
        input = received;
        return {
          outcome: "SUCCESS",
          failureCategory: null,
          safeErrorCode: null,
          statusCode: 204,
          durationMs: 42,
        };
      },
    },
  );

  assert.equal(input.url, "https://api.example.com/health");
  assert.equal(input.method, "GET");
  assert.deepEqual(result.observation, {
    outcome: "SUCCESS",
    failureCategory: null,
    safeErrorCode: null,
    statusCode: 204,
    durationMs: 42,
    region: "us-east-1",
    startedAt: new Date("2026-11-27T00:00:02.000Z"),
    completedAt: new Date("2026-11-27T00:00:03.000Z"),
  });
  assert.equal("headers" in result.observation, false);
});
