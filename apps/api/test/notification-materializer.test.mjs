import assert from "node:assert/strict";
import test from "node:test";
import { materializeNextNotificationIntent } from "../dist/alerts/notification-materializer.js";

const now = new Date("2026-01-01T00:00:00.000Z");
const payload = {
  incidentId: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  monitorId: "33333333-3333-4333-8333-333333333333",
  transitionSequence: 1,
  eventType: "OPENED",
  occurredAt: now.toISOString(),
  destinationSnapshot: [
    {
      destinationId: "44444444-4444-4444-8444-444444444444",
      destinationType: "EMAIL",
      destinationVersion: 2,
    },
    {
      destinationId: "55555555-5555-4555-8555-555555555555",
      destinationType: "WEBHOOK",
      destinationVersion: 1,
    },
  ],
  payloadVersion: 1,
};

test("a committed intent creates one delivery per snapshotted destination", async () => {
  let eventWrite;
  let deliveries;
  let dispatched;
  const transaction = {
    $queryRaw: async () => [
      {
        id: "66666666-6666-4666-8666-666666666666",
        kind: "incident.notification.opened",
        payload,
      },
    ],
    notificationEvent: {
      upsert: async (input) => {
        eventWrite = input;
        return { id: "77777777-7777-4777-8777-777777777777" };
      },
    },
    alertDestination: {
      findMany: async () => [
        {
          id: payload.destinationSnapshot[0].destinationId,
          enabled: true,
          deletedAt: null,
        },
        {
          id: payload.destinationSnapshot[1].destinationId,
          enabled: true,
          deletedAt: now,
        },
      ],
    },
    notificationDelivery: {
      createMany: async (input) => {
        deliveries = input;
        return { count: input.data.length };
      },
    },
    outboxEvent: {
      updateMany: async (input) => void (dispatched = input),
    },
  };
  const database = {
    outboxEvent: {
      findFirst: async () => ({
        id: "66666666-6666-4666-8666-666666666666",
      }),
    },
    $transaction: async (work) => work(transaction),
  };

  assert.equal(await materializeNextNotificationIntent(database, now), true);
  assert.equal(eventWrite.create.type, "INCIDENT_OPENED");
  assert.equal(deliveries.data.length, 2);
  assert.equal(deliveries.data[0].status, "PENDING");
  assert.equal(deliveries.data[1].status, "SUPPRESSED");
  assert.equal(deliveries.data[1].terminalReason, "DESTINATION_DELETED");
  assert.equal(deliveries.skipDuplicates, true);
  assert.equal(dispatched.data.dispatchedAt, now);
});

test("materialization failures remain recoverable through outbox retry", async () => {
  let retry;
  const database = {
    outboxEvent: {
      findFirst: async () => ({ id: "event-id" }),
      findUnique: async () => ({ attemptCount: 2 }),
      updateMany: async (input) => void (retry = input),
    },
    $transaction: async () => {
      throw new Error("database unavailable");
    },
  };
  assert.equal(await materializeNextNotificationIntent(database, now), true);
  assert.equal(retry.data.attemptCount, 3);
  assert.equal(retry.data.lastErrorCode, "NOTIFICATION_MATERIALIZATION_FAILED");
  assert.ok(retry.data.retryAt > now);
});

test("an empty notification outbox is reported without writes", async () => {
  const database = {
    outboxEvent: { findFirst: async () => null },
  };
  assert.equal(await materializeNextNotificationIntent(database, now), false);
});

test("repeated materialization remains idempotent", async () => {
  const deliveryKeys = new Set();
  let inserted = 0;
  const transaction = {
    $queryRaw: async () => [
      {
        id: "66666666-6666-4666-8666-666666666666",
        kind: "incident.notification.opened",
        payload: {
          ...payload,
          destinationSnapshot: [payload.destinationSnapshot[0]],
        },
      },
    ],
    notificationEvent: {
      upsert: async () => ({
        id: "77777777-7777-4777-8777-777777777777",
      }),
    },
    alertDestination: {
      findMany: async () => [
        {
          id: payload.destinationSnapshot[0].destinationId,
          enabled: true,
          deletedAt: null,
        },
      ],
    },
    notificationDelivery: {
      createMany: async ({ data, skipDuplicates }) => {
        assert.equal(skipDuplicates, true);
        for (const delivery of data) {
          const key = `${delivery.eventId}:${delivery.destinationId}`;
          if (!deliveryKeys.has(key)) {
            deliveryKeys.add(key);
            inserted += 1;
          }
        }
        return { count: inserted };
      },
    },
    outboxEvent: { updateMany: async () => ({ count: 1 }) },
  };
  const database = {
    outboxEvent: {
      findFirst: async () => ({
        id: "66666666-6666-4666-8666-666666666666",
      }),
    },
    $transaction: async (work) => work(transaction),
  };
  await materializeNextNotificationIntent(database, now);
  await materializeNextNotificationIntent(database, now);
  assert.equal(deliveryKeys.size, 1);
  assert.equal(inserted, 1);
});
