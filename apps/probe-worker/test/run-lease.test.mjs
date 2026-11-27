import assert from "node:assert/strict";
import test from "node:test";
import {
  acquireRunLease,
  RUN_LEASE_SAFETY_MARGIN_MS,
  StaleRunLeaseError,
  withCurrentRunLease,
} from "../dist/run-lease.js";

test("lease acquisition increments fencing and exceeds request deadline", async () => {
  const now = new Date("2026-11-27T00:00:00.000Z");
  let update;
  const current = {
    workspaceId: "workspace-id",
    monitorId: "monitor-id",
    generation: 1,
    scheduledAt: now,
    state: "PLANNED",
    leaseUntil: null,
    fencingToken: 4n,
    attemptCount: 1,
    startedAt: null,
  };
  const transaction = {
    $executeRaw: async () => undefined,
    $queryRaw: async () => [
      {
        generation: 1,
        enabled: true,
        deletedAt: null,
        timeoutMs: 15_000,
        workspaceDeletingAt: null,
      },
    ],
    checkRun: {
      findFirst: async ({ where }) =>
        typeof where.id === "object" ? null : current,
      updateMany: async (value) => {
        update = value;
        return { count: 1 };
      },
    },
  };
  const lease = await acquireRunLease(
    { $transaction: async (work) => work(transaction) },
    "11111111-1111-4111-8111-111111111111",
    now,
  );

  assert.equal(lease.fencingToken, 5n);
  assert.equal(lease.attemptCount, 2);
  assert.equal(
    lease.leaseUntil.getTime() - now.getTime(),
    15_000 + RUN_LEASE_SAFETY_MARGIN_MS,
  );
  assert.deepEqual(update.data.fencingToken, { increment: 1 });
  assert.equal(update.data.state, "RUNNING");
});

test("a competing lease acquisition returns no authority", async () => {
  const current = {
    workspaceId: "workspace-id",
    monitorId: "monitor-id",
    generation: 1,
    scheduledAt: new Date(0),
    state: "RUNNING",
    leaseUntil: new Date(0),
    fencingToken: 2n,
    attemptCount: 1,
    startedAt: new Date(0),
  };
  const transaction = {
    $executeRaw: async () => undefined,
    $queryRaw: async () => [
      {
        generation: 1,
        enabled: true,
        deletedAt: null,
        timeoutMs: 1_000,
        workspaceDeletingAt: null,
      },
    ],
    checkRun: {
      findFirst: async ({ where }) => (where.id?.not ? null : current),
      updateMany: async () => ({ count: 0 }),
    },
  };
  assert.equal(
    await acquireRunLease(
      { $transaction: async (work) => work(transaction) },
      "11111111-1111-4111-8111-111111111111",
    ),
    null,
  );
});

test("an active monitor lease turns a competing slot into skipped unknown", async () => {
  const now = new Date("2026-11-27T00:00:00.000Z");
  const writes = {};
  const current = {
    workspaceId: "workspace-id",
    monitorId: "monitor-id",
    generation: 1,
    scheduledAt: new Date("2026-11-26T23:59:00.000Z"),
    state: "DISPATCHED",
    leaseUntil: null,
    fencingToken: 0n,
    attemptCount: 0,
    startedAt: null,
  };
  const transaction = {
    $executeRaw: async () => void (writes.locked = true),
    $queryRaw: async () => [
      {
        generation: 1,
        enabled: true,
        deletedAt: null,
        timeoutMs: 10_000,
        workspaceDeletingAt: null,
      },
    ],
    checkRun: {
      findFirst: async ({ where }) =>
        where.id?.not ? { id: "active-run" } : current,
      updateMany: async ({ data }) => {
        writes.run = data;
        return { count: 1 };
      },
    },
    checkResult: {
      create: async ({ data }) => void (writes.result = data),
    },
    monitorState: {
      update: async ({ data }) => void (writes.state = data),
    },
  };
  const lease = await acquireRunLease(
    { $transaction: async (work) => work(transaction) },
    "11111111-1111-4111-8111-111111111111",
    now,
  );

  assert.equal(lease, null);
  assert.equal(writes.locked, true);
  assert.equal(writes.run.state, "SKIPPED");
  assert.equal(writes.result.outcome, "SKIPPED");
  assert.equal(writes.result.safeErrorCode, "OVERLAPPING_RUN");
  assert.equal(writes.state.health, "UNKNOWN");
});

test("stale generation is skipped without changing current monitor health", async () => {
  const now = new Date("2026-11-27T00:00:00.000Z");
  const writes = {};
  const transaction = {
    $executeRaw: async () => undefined,
    $queryRaw: async () => [
      {
        generation: 3,
        enabled: true,
        deletedAt: null,
        timeoutMs: 10_000,
        workspaceDeletingAt: null,
      },
    ],
    checkRun: {
      findFirst: async () => ({
        workspaceId: "workspace-id",
        monitorId: "monitor-id",
        generation: 2,
        scheduledAt: new Date("2026-11-26T23:59:00.000Z"),
        state: "DISPATCHED",
        leaseUntil: null,
        fencingToken: 0n,
        attemptCount: 0,
        startedAt: null,
      }),
      updateMany: async ({ data }) => {
        writes.run = data;
        return { count: 1 };
      },
    },
    checkResult: {
      create: async ({ data }) => void (writes.result = data),
    },
    monitorState: {
      update: async () => assert.fail("stale run changed current health"),
    },
  };

  assert.equal(
    await acquireRunLease(
      { $transaction: async (work) => work(transaction) },
      "11111111-1111-4111-8111-111111111111",
      now,
    ),
    null,
  );
  assert.equal(writes.run.state, "SKIPPED");
  assert.equal(writes.result.safeErrorCode, "STALE_GENERATION");
});

test("only a current fenced lease holder may execute commit work", async () => {
  let workCalls = 0;
  let query = 0;
  const transaction = {
    $queryRaw: async () => (++query === 1 ? [{ id: "run-id" }] : []),
  };
  await assert.rejects(
    withCurrentRunLease(
      { $transaction: async (work) => work(transaction) },
      { runId: "11111111-1111-4111-8111-111111111111", fencingToken: 8n },
      async () => void (workCalls += 1),
    ),
    (error) => error instanceof StaleRunLeaseError,
  );
  assert.equal(workCalls, 1, "expiry after work forces transaction rollback");

  const stale = { $queryRaw: async () => [] };
  workCalls = 0;
  await assert.rejects(
    withCurrentRunLease(
      { $transaction: async (work) => work(stale) },
      { runId: "11111111-1111-4111-8111-111111111111", fencingToken: 7n },
      async () => void (workCalls += 1),
    ),
    (error) => error instanceof StaleRunLeaseError,
  );
  assert.equal(workCalls, 0);
});
