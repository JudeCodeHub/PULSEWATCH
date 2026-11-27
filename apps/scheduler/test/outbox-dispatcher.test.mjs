import assert from "node:assert/strict";
import test from "node:test";
import {
  CHECK_RUN_DISPATCH_KIND,
  dispatchNextRunEvent,
  OUTBOX_POLL_INTERVAL_MS,
  pollRunOutbox,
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

test("delivery failure leaves the outbox event pending by aborting transaction", async () => {
  const { database, writes } = databaseWithEvent({
    id: "event-id",
    aggregateId: "run-id",
    payload: {},
    attemptCount: 0,
  });
  await assert.rejects(
    dispatchNextRunEvent(database, async () => {
      throw new Error("queue unavailable");
    }),
    /queue unavailable/u,
  );
  assert.equal(writes.update, undefined);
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
