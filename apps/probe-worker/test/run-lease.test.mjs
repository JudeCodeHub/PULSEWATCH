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
  const transaction = {
    checkRun: {
      findFirst: async () => ({
        state: "PLANNED",
        leaseUntil: null,
        fencingToken: 4n,
        attemptCount: 1,
        startedAt: null,
        monitor: { timeoutMs: 15_000 },
      }),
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
  const transaction = {
    checkRun: {
      findFirst: async () => ({
        state: "RUNNING",
        leaseUntil: new Date(0),
        fencingToken: 2n,
        attemptCount: 1,
        startedAt: new Date(0),
        monitor: { timeoutMs: 1_000 },
      }),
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
