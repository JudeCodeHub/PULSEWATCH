import assert from "node:assert/strict";
import test from "node:test";
import { planDueRuns } from "../dist/due-monitor-claimer.js";

test("run planning uses stable identity and advances from prior cadence", async () => {
  const scheduledAt = new Date("2026-11-27T00:00:00.000Z");
  const writes = {};
  const order = [];
  const transaction = {
    $queryRaw: async () => [
      {
        id: "11111111-1111-4111-8111-111111111111",
        workspaceId: "22222222-2222-4222-8222-222222222222",
        generation: 7,
        nextDueAt: scheduledAt,
        claimedAt: scheduledAt,
        intervalSeconds: 300,
      },
    ],
    checkRun: {
      create: async ({ data }) => {
        order.push("run");
        writes.run = data;
        return { id: "run-id", ...data };
      },
    },
    monitor: {
      updateMany: async ({ where, data }) => {
        order.push("monitor");
        writes.monitorWhere = where;
        writes.monitorData = data;
        return { count: 1 };
      },
    },
    outboxEvent: {
      create: async ({ data }) => {
        order.push("outbox");
        writes.outbox = data;
        return { id: "event-id" };
      },
    },
  };
  const database = {
    $transaction: async (work) => work(transaction),
  };

  const runs = await planDueRuns(database);

  assert.deepEqual(writes.run, {
    workspaceId: "22222222-2222-4222-8222-222222222222",
    monitorId: "11111111-1111-4111-8111-111111111111",
    generation: 7,
    scheduledAt,
  });
  assert.equal(writes.monitorWhere.nextDueAt, scheduledAt);
  assert.equal(
    writes.monitorData.nextDueAt.toISOString(),
    "2026-11-27T00:05:00.000Z",
  );
  assert.equal(runs[0].id, "run-id");
  assert.deepEqual(order, ["run", "monitor", "outbox"]);
  assert.deepEqual(writes.outbox, {
    kind: "check-run.dispatch",
    aggregateId: "run-id",
    payload: {
      runId: "run-id",
      workspaceId: "22222222-2222-4222-8222-222222222222",
      monitorId: "11111111-1111-4111-8111-111111111111",
      generation: 7,
      scheduledAt: "2026-11-27T00:00:00.000Z",
    },
  });
});

test("dispatch outbox failure aborts the planning transaction", async () => {
  const transaction = {
    $queryRaw: async () => [
      {
        id: "monitor-id",
        workspaceId: "workspace-id",
        generation: 1,
        nextDueAt: new Date("2026-11-27T00:00:00.000Z"),
        claimedAt: new Date("2026-11-27T00:00:00.000Z"),
        intervalSeconds: 60,
      },
    ],
    checkRun: { create: async ({ data }) => ({ id: "run-id", ...data }) },
    monitor: { updateMany: async () => ({ count: 1 }) },
    outboxEvent: {
      create: async () => {
        throw new Error("synthetic outbox failure");
      },
    },
  };
  await assert.rejects(
    planDueRuns({ $transaction: async (work) => work(transaction) }),
    /synthetic outbox failure/u,
  );
});

test("planning fails transactionally when the claimed monitor changes", async () => {
  const transaction = {
    $queryRaw: async () => [
      {
        id: "monitor-id",
        workspaceId: "workspace-id",
        generation: 1,
        nextDueAt: new Date("2026-11-27T00:00:00.000Z"),
        claimedAt: new Date("2026-11-27T00:00:00.000Z"),
        intervalSeconds: 60,
      },
    ],
    checkRun: { create: async ({ data }) => ({ id: "run-id", ...data }) },
    monitor: { updateMany: async () => ({ count: 0 }) },
  };
  await assert.rejects(
    planDueRuns({ $transaction: async (work) => work(transaction) }),
    /changed while planning/u,
  );
});

test("runs over one interval late expire as unknown without dispatch bursts", async () => {
  const writes = {};
  const scheduledAt = new Date("2026-11-27T00:00:00.000Z");
  const claimedAt = new Date("2026-11-27T00:05:01.000Z");
  const transaction = {
    $queryRaw: async () => [
      {
        id: "monitor-id",
        workspaceId: "workspace-id",
        generation: 2,
        nextDueAt: scheduledAt,
        claimedAt,
        intervalSeconds: 60,
      },
    ],
    checkRun: {
      create: async ({ data }) => {
        writes.run = data;
        return { id: "run-id", ...data };
      },
    },
    monitor: {
      updateMany: async ({ data }) => {
        writes.monitor = data;
        return { count: 1 };
      },
    },
    checkResult: {
      create: async ({ data }) => void (writes.result = data),
    },
    monitorState: {
      update: async ({ data }) => void (writes.state = data),
    },
    outboxEvent: {
      create: async () => assert.fail("expired run must not be dispatched"),
    },
  };

  const runs = await planDueRuns({
    $transaction: async (work) => work(transaction),
  });

  assert.equal(writes.run.state, "EXPIRED");
  assert.equal(writes.result.outcome, "UNKNOWN");
  assert.equal(writes.result.safeErrorCode, "RUN_EXPIRED");
  assert.equal(writes.state.health, "UNKNOWN");
  assert.equal(
    writes.monitor.nextDueAt.toISOString(),
    "2026-11-27T00:06:00.000Z",
  );
  assert.equal(runs[0].state, "EXPIRED");
});
