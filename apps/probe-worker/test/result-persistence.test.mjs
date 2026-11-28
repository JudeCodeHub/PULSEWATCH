import assert from "node:assert/strict";
import test from "node:test";
import { persistQueuedProbeResult } from "../dist/result-persistence.js";

const runId = "11111111-1111-4111-8111-111111111111";
const startedAt = new Date("2026-01-01T00:00:01.000Z");
const completedAt = new Date("2026-01-01T00:00:01.125Z");

function probeResult(overrides = {}) {
  return {
    kind: "RESULT",
    lease: { runId, fencingToken: 4n },
    observation: {
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
      safeErrorCode: "STATUS_ASSERTION_FAILED",
      statusCode: 503,
      durationMs: 125,
      region: "us-east-1",
      startedAt,
      completedAt,
      ...overrides,
    },
  };
}

function database(insertCount = 1, stateUpdateCount = 1) {
  const writes = { result: null, completion: null, state: null };
  const transaction = {
    $queryRaw: async (strings) =>
      strings.join("").includes("monitor_state") ||
      strings.join("").includes("maintenance_windows")
        ? []
        : [{ id: runId }],
    checkRun: {
      findUniqueOrThrow: async () => ({
        workspaceId: "22222222-2222-4222-8222-222222222222",
        monitorId: "33333333-3333-4333-8333-333333333333",
        generation: 7,
        scheduledAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
      updateMany: async (input) => {
        writes.completion = input;
        return { count: 1 };
      },
    },
    checkResult: {
      createMany: async (input) => {
        writes.result = input;
        return { count: insertCount };
      },
    },
    monitorState: {
      updateMany: async (input) => {
        writes.state = input;
        return { count: stateUpdateCount };
      },
    },
  };
  return {
    client: { $transaction: async (work) => work(transaction) },
    writes,
  };
}

test("persists one sanitized result and completes its fenced run", async () => {
  const { client, writes } = database();
  const result = probeResult({ responseBody: "secret", error: "raw error" });

  assert.equal(await persistQueuedProbeResult(client, result), true);
  assert.deepEqual(writes.result.data[0], {
    runId,
    workspaceId: "22222222-2222-4222-8222-222222222222",
    monitorId: "33333333-3333-4333-8333-333333333333",
    scheduledAt: new Date("2026-01-01T00:00:00.000Z"),
    startedAt,
    completedAt,
    outcome: "FAILURE",
    failureCategory: "ENDPOINT",
    statusCode: 503,
    durationMs: 125,
    region: "us-east-1",
    safeErrorCode: "STATUS_ASSERTION_FAILED",
  });
  assert.equal(writes.result.skipDuplicates, true);
  assert.deepEqual(writes.completion.data, {
    state: "COMPLETED",
    completedAt,
    leaseUntil: null,
  });
  assert.deepEqual(writes.state, {
    where: {
      monitorId: "33333333-3333-4333-8333-333333333333",
      monitor: { generation: 7 },
      OR: [
        { lastScheduledAt: null },
        {
          lastScheduledAt: {
            lt: new Date("2026-01-01T00:00:00.000Z"),
          },
        },
      ],
    },
    data: {
      lastScheduledAt: new Date("2026-01-01T00:00:00.000Z"),
      lastResultAt: completedAt,
    },
  });
});

test("a duplicate result produces no second run update", async () => {
  const { client, writes } = database(0);
  assert.equal(await persistQueuedProbeResult(client, probeResult()), false);
  assert.equal(writes.completion, null);
  assert.equal(writes.state, null);
});

test("a worker killed after the request cannot commit with a superseded fence", async () => {
  let writes = 0;
  const transaction = {
    $queryRaw: async () => [],
    checkResult: {
      createMany: async () => void (writes += 1),
    },
  };
  await assert.rejects(
    persistQueuedProbeResult(
      { $transaction: async (work) => work(transaction) },
      probeResult(),
    ),
    (error) => error.name === "StaleRunLeaseError",
  );
  assert.equal(writes, 0);
});

test("a retry after result commit cannot repeat authoritative effects", async () => {
  let resultExists = false;
  let completions = 0;
  let stateUpdates = 0;
  const transaction = {
    $queryRaw: async (strings) =>
      strings.join("").includes("monitor_state") ||
      strings.join("").includes("maintenance_windows")
        ? []
        : [{ id: runId }],
    checkRun: {
      findUniqueOrThrow: async () => ({
        workspaceId: "22222222-2222-4222-8222-222222222222",
        monitorId: "33333333-3333-4333-8333-333333333333",
        generation: 7,
        scheduledAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
      updateMany: async () => {
        completions += 1;
        return { count: 1 };
      },
    },
    checkResult: {
      createMany: async () => {
        if (resultExists) return { count: 0 };
        resultExists = true;
        return { count: 1 };
      },
    },
    monitorState: {
      updateMany: async () => {
        stateUpdates += 1;
        return { count: 1 };
      },
    },
  };
  const client = { $transaction: async (work) => work(transaction) };
  assert.equal(await persistQueuedProbeResult(client, probeResult()), true);
  assert.equal(await persistQueuedProbeResult(client, probeResult()), false);
  assert.equal(completions, 1);
  assert.equal(stateUpdates, 1);
});

test("stale generation or out-of-order observations cannot advance current state", async () => {
  const { client, writes } = database(1, 0);
  assert.equal(await persistQueuedProbeResult(client, probeResult()), true);
  assert.equal(writes.state.where.monitor.generation, 7);
  assert.deepEqual(writes.state.where.OR, [
    { lastScheduledAt: null },
    {
      lastScheduledAt: { lt: new Date("2026-01-01T00:00:00.000Z") },
    },
  ]);
});

test("rejects unsafe error codes before opening a transaction", async () => {
  let transactions = 0;
  await assert.rejects(
    persistQueuedProbeResult(
      {
        $transaction: async () => void (transactions += 1),
      },
      probeResult({ safeErrorCode: "raw connection failed: password=secret" }),
    ),
    /INVALID_PROBE_RESULT/,
  );
  assert.equal(transactions, 0);
});
