import assert from "node:assert/strict";
import test from "node:test";
import {
  claimNextDelivery,
  DELIVERY_CLAIM_TTL_MS,
  releaseDeliveryClaim,
} from "../dist/delivery-claim.js";

const now = new Date("2026-01-01T00:00:00.000Z");

test("delivery claims use skip-locked leases and return persisted ownership", async () => {
  let sql;
  let values;
  const database = {
    notificationDelivery: { updateMany: async () => ({ count: 0 }) },
    $queryRaw: async (strings, ...parameters) => {
      sql = strings.join("?");
      values = parameters;
      return [
        {
          id: "11111111-1111-4111-8111-111111111111",
          workspaceId: "22222222-2222-4222-8222-222222222222",
          eventId: "33333333-3333-4333-8333-333333333333",
          destinationId: "44444444-4444-4444-8444-444444444444",
          attemptCount: 0,
          createdAt: now,
          claimToken: "55555555-5555-4555-8555-555555555555",
          claimedAt: now,
          claimExpiresAt: new Date(now.getTime() + DELIVERY_CLAIM_TTL_MS),
        },
      ];
    },
  };
  const claim = await claimNextDelivery(
    database,
    now,
    "55555555-5555-4555-8555-555555555555",
  );
  assert.match(sql, /FOR UPDATE SKIP LOCKED/u);
  assert.match(sql, /claim_expires_at/u);
  assert.match(
    sql,
    /earlier_delivery\.destination_id = delivery\.destination_id/u,
  );
  assert.match(sql, /earlier_event\.incident_id = event\.incident_id/u);
  assert.match(
    sql,
    /earlier_event\.transition_sequence < event\.transition_sequence/u,
  );
  assert.match(sql, /earlier_delivery\.status IN \('PENDING', 'RETRYING'\)/u);
  assert.equal(values.includes(now), true);
  assert.equal(claim.claimToken, "55555555-5555-4555-8555-555555555555");
  assert.equal(
    claim.claimExpiresAt.getTime() - claim.claimedAt.getTime(),
    DELIVERY_CLAIM_TTL_MS,
  );
});

test("ordering is scoped to the same incident and destination", async () => {
  let sql;
  const database = {
    notificationDelivery: { updateMany: async () => ({ count: 0 }) },
    $queryRaw: async (strings) => {
      sql = strings.join("?");
      return [];
    },
  };
  assert.equal(await claimNextDelivery(database, now), null);
  assert.match(sql, /earlier_delivery\.workspace_id = delivery\.workspace_id/u);
  assert.match(
    sql,
    /earlier_delivery\.destination_id = delivery\.destination_id/u,
  );
  assert.match(sql, /earlier_event\.incident_id = event\.incident_id/u);
  assert.doesNotMatch(
    sql,
    /earlier_event\.workspace_id = event\.workspace_id/u,
  );
});

test("concurrent claimers cannot receive the same persisted delivery", async () => {
  let available = true;
  const database = {
    notificationDelivery: { updateMany: async () => ({ count: 0 }) },
    $queryRaw: async (strings, ...values) => {
      if (!available) return [];
      available = false;
      return [
        {
          id: "delivery-id",
          workspaceId: "workspace-id",
          eventId: "event-id",
          destinationId: "destination-id",
          attemptCount: 0,
          createdAt: now,
          claimToken: values[1],
          claimedAt: values[0],
          claimExpiresAt: values[2],
        },
      ];
    },
  };
  const [first, second] = await Promise.all([
    claimNextDelivery(database, now, "55555555-5555-4555-8555-555555555555"),
    claimNextDelivery(database, now, "66666666-6666-4666-8666-666666666666"),
  ]);
  assert.equal([first, second].filter(Boolean).length, 1);
});

test("only the current claim owner can release a delivery", async () => {
  let mutation;
  const database = {
    notificationDelivery: {
      updateMany: async (input) => {
        mutation = input;
        return { count: 1 };
      },
    },
  };
  const released = await releaseDeliveryClaim(
    database,
    { id: "delivery-id", claimToken: "claim-token" },
    new Date("2026-01-01T00:01:00.000Z"),
  );
  assert.equal(released, true);
  assert.deepEqual(mutation.where, {
    id: "delivery-id",
    claimToken: "claim-token",
  });
  assert.equal(mutation.data.claimToken, null);
  assert.equal(mutation.data.status, "RETRYING");
});
