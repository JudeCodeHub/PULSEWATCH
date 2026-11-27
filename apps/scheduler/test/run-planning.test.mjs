import assert from "node:assert/strict";
import test from "node:test";
import { planDueRuns } from "../dist/due-monitor-claimer.js";

test("run planning uses stable identity and advances from prior cadence", async () => {
  const scheduledAt = new Date("2026-11-27T00:00:00.000Z");
  const writes = {};
  const transaction = {
    $queryRaw: async () => [
      {
        id: "11111111-1111-4111-8111-111111111111",
        workspaceId: "22222222-2222-4222-8222-222222222222",
        generation: 7,
        nextDueAt: scheduledAt,
        intervalSeconds: 300,
      },
    ],
    checkRun: {
      create: async ({ data }) => {
        writes.run = data;
        return { id: "run-id", ...data };
      },
    },
    monitor: {
      updateMany: async ({ where, data }) => {
        writes.monitorWhere = where;
        writes.monitorData = data;
        return { count: 1 };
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
});

test("planning fails transactionally when the claimed monitor changes", async () => {
  const transaction = {
    $queryRaw: async () => [
      {
        id: "monitor-id",
        workspaceId: "workspace-id",
        generation: 1,
        nextDueAt: new Date(),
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
