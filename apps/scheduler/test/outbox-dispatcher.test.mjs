import assert from "node:assert/strict";
import test from "node:test";
import {
  CHECK_RUN_DISPATCH_KIND,
  dispatchNextRunEvent,
  dispatchRetryDelayMs,
  OUTBOX_POLL_INTERVAL_MS,
  pollRunOutbox,
  readOutboxBacklogMetrics,
} from "../dist/outbox-dispatcher.js";

function databaseWithEvent(event) {
  const writes = {};
  const transaction = {
    $queryRaw: async (strings, ...values) => {
      writes.sql = strings.join("?");
      writes.values = values;
      return event ? [event] : [];
    },
    outboxEvent: {
      updateMany: async ({ where, data }) => {
        writes.update = { where, data };
        return { count: 1 };
      },
    },
  };
  return {
    writes,
    database: { $transaction: async (work) => work(transaction) },
  };
}

test("dispatcher locks one pending event and completes only after delivery", async () => {
  const event = {
    id: "event-id",
    aggregateId: "run-id",
    payload: { runId: "run-id" },
    attemptCount: 0,
  };
  const { database, writes } = databaseWithEvent(event);
  const order = [];
  const now = new Date("2026-11-27T00:00:00.000Z");
  const dispatched = await dispatchNextRunEvent(
    database,
    async (received) => {
      order.push("deliver");
      assert.equal(received, event);
    },
    now,
  );
  order.push("complete");

  assert.equal(dispatched, true);
  assert.match(writes.sql, /FOR UPDATE SKIP LOCKED/u);
  assert.match(writes.sql, /dispatched_at IS NULL/u);
  assert.equal(writes.values[0], CHECK_RUN_DISPATCH_KIND);
  assert.deepEqual(writes.update, {
    where: { id: "event-id", dispatchedAt: null },
    data: { dispatchedAt: now, lastErrorCode: null },
  });
  assert.deepEqual(order, ["deliver", "complete"]);
});

test("delivery failure retains the event with exponential retry state", async () => {
  const now = new Date("2026-11-27T00:00:00.000Z");
  const { database, writes } = databaseWithEvent({
    id: "event-id",
    aggregateId: "run-id",
    payload: {},
    attemptCount: 0,
  });
  assert.equal(
    await dispatchNextRunEvent(
      database,
      async () => {
        throw new Error("queue unavailable");
      },
      now,
    ),
    true,
  );
  assert.deepEqual(writes.update, {
    where: { id: "event-id", dispatchedAt: null },
    data: {
      attemptCount: 1,
      retryAt: new Date(now.getTime() + dispatchRetryDelayMs(1)),
      lastErrorCode: "QUEUE_DISPATCH_FAILED",
    },
  });
});

test("backlog metrics expose pending, due, and oldest event age", async () => {
  const now = new Date("2026-11-27T00:01:00.000Z");
  const metrics = await readOutboxBacklogMetrics(
    {
      $queryRaw: async () => [
        {
          pendingCount: 7,
          dueCount: 3,
          oldestCreatedAt: new Date("2026-11-27T00:00:15.000Z"),
        },
      ],
    },
    now,
  );
  assert.deepEqual(metrics, {
    pendingCount: 7,
    dueCount: 3,
    oldestAgeMs: 45_000,
  });
});

test("idle outbox role polls without spinning and stops cleanly", async () => {
  const controller = new AbortController();
  const waits = [];
  await pollRunOutbox({
    signal: controller.signal,
    dispatch: async () => false,
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
      controller.abort();
    },
  });
  assert.deepEqual(waits, [OUTBOX_POLL_INTERVAL_MS]);
});
