import assert from "node:assert/strict";
import test from "node:test";
import { reconcileIncompleteRuns } from "../dist/run-reconciler.js";

const now = new Date("2026-01-01T00:01:00.000Z");

function run(overrides = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    workspaceId: "22222222-2222-4222-8222-222222222222",
    monitorId: "33333333-3333-4333-8333-333333333333",
    generation: 3,
    scheduledAt: new Date("2026-01-01T00:00:30.000Z"),
    intervalSeconds: 60,
    currentGeneration: 3,
    enabled: true,
    deletedAt: null,
    workspaceDeletingAt: null,
    ...overrides,
  };
}

function database(candidate) {
  const writes = { runs: [], outbox: [], results: [], states: [] };
  const transaction = {
    $queryRaw: async () => [candidate],
    checkRun: {
      update: async (input) => void writes.runs.push(input),
    },
    outboxEvent: {
      create: async (input) => void writes.outbox.push(input),
    },
    checkResult: {
      create: async (input) => void writes.results.push(input),
    },
    monitorState: {
      updateMany: async (input) => void writes.states.push(input),
    },
  };
  return {
    client: { $transaction: async (work) => work(transaction) },
    writes,
  };
}

test("a queue loss or kill before request redispatches the timely run", async () => {
  const { client, writes } = database(run());
  assert.equal(await reconcileIncompleteRuns(client, 10, now), 1);
  assert.deepEqual(writes.runs[0].data, {
    state: "DISPATCHED",
    leaseUntil: null,
  });
  assert.equal(writes.outbox[0].data.kind, "check-run.dispatch");
  assert.equal(writes.results.length, 0);
  assert.equal(writes.states.length, 0);
});

test("expires a late slot as an unknown observation", async () => {
  const { client, writes } = database(
    run({ scheduledAt: new Date("2025-12-31T23:59:59.000Z") }),
  );
  await reconcileIncompleteRuns(client, 10, now);
  assert.equal(writes.runs[0].data.state, "EXPIRED");
  assert.equal(writes.results[0].data.outcome, "UNKNOWN");
  assert.equal(writes.results[0].data.safeErrorCode, "RUN_EXPIRED");
  assert.equal(writes.outbox.length, 0);
  assert.equal(writes.states[0].where.monitor.generation, 3);
});

test("expires an invalidated generation without changing its current state", async () => {
  const { client, writes } = database(run({ currentGeneration: 4 }));
  await reconcileIncompleteRuns(client, 10, now);
  assert.equal(writes.results[0].data.safeErrorCode, "RUN_INVALIDATED");
  assert.equal(writes.states[0].where.monitor.generation, 3);
  assert.equal(writes.outbox.length, 0);
});
