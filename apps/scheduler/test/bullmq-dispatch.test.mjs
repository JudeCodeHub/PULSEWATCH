import assert from "node:assert/strict";
import test from "node:test";
import {
  bullMqConnectionFromUrl,
  checkRunJobId,
  createBullMqRunDelivery,
  PROBE_JOB_NAME,
} from "../dist/bullmq-dispatch.js";

const runId = "11111111-1111-4111-8111-111111111111";

test("committed run uses a deterministic BullMQ-safe job identity", async () => {
  const writes = [];
  const deliver = createBullMqRunDelivery({
    add: async (...arguments_) => void writes.push(arguments_),
    getJob: async () => null,
    close: async () => {},
  });
  await deliver({
    id: "event-id",
    aggregateId: runId,
    attemptCount: 0,
    payload: {
      runId,
      workspaceId: "22222222-2222-4222-8222-222222222222",
      monitorId: "33333333-3333-4333-8333-333333333333",
      generation: 4,
      scheduledAt: "2026-11-27T00:00:00.000Z",
    },
  });

  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], PROBE_JOB_NAME);
  assert.equal(writes[0][1].runId, runId);
  assert.equal(writes[0][2].jobId, `check-run-${runId}`);
  assert.doesNotMatch(writes[0][2].jobId, /:/u);
  assert.equal(checkRunJobId(runId), checkRunJobId(runId));
});

test("invalid or mismatched committed payload never reaches BullMQ", async () => {
  let added = false;
  const deliver = createBullMqRunDelivery({
    add: async () => void (added = true),
    getJob: async () => null,
    close: async () => {},
  });
  await assert.rejects(
    deliver({
      id: "event-id",
      aggregateId: runId,
      attemptCount: 0,
      payload: { runId: "different" },
    }),
    /INVALID_CHECK_RUN_DISPATCH_PAYLOAD/u,
  );
  assert.equal(added, false);
});

test("a completed transport job is replaced for database reconciliation", async () => {
  let removed = false;
  let added = false;
  const deliver = createBullMqRunDelivery({
    getJob: async () => ({
      getState: async () => "completed",
      remove: async () => void (removed = true),
    }),
    add: async () => void (added = true),
    close: async () => {},
  });
  await deliver({
    id: "reconcile-event",
    aggregateId: runId,
    attemptCount: 0,
    payload: {
      runId,
      workspaceId: "22222222-2222-4222-8222-222222222222",
      monitorId: "33333333-3333-4333-8333-333333333333",
      generation: 4,
      scheduledAt: "2026-11-27T00:00:00.000Z",
    },
  });
  assert.equal(removed, true);
  assert.equal(added, true);
});

test("Redis URL becomes explicit BullMQ connection settings", () => {
  assert.deepEqual(
    bullMqConnectionFromUrl("rediss://worker:secret@queue.example.com:6380/4"),
    {
      host: "queue.example.com",
      port: 6380,
      db: 4,
      username: "worker",
      password: "secret",
      tls: {},
    },
  );
});
