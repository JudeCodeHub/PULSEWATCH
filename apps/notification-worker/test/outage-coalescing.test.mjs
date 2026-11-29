import assert from "node:assert/strict";
import test from "node:test";
import { coalesceResolvedDelivery } from "../dist/outage-coalescing.js";

const claim = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  eventId: "33333333-3333-4333-8333-333333333333",
  destinationId: "44444444-4444-4444-8444-444444444444",
  attemptCount: 0,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  claimToken: "55555555-5555-4555-8555-555555555555",
  claimedAt: new Date("2026-01-01T00:00:10.000Z"),
  claimExpiresAt: new Date("2026-01-01T00:01:10.000Z"),
};

test("recovery before the first opening attempt is atomically coalesced", async () => {
  const updates = [];
  const transaction = {
    notificationDelivery: {
      findFirst: async (input) =>
        "id" in input.where
          ? {
              destinationId: claim.destinationId,
              event: {
                incidentId: "incident-id",
                type: "INCIDENT_OPENED",
                transitionSequence: 1,
              },
            }
          : { id: "resolved-delivery", eventId: "resolved-event" },
      updateMany: async (input) => {
        updates.push(input);
        return { count: 1 };
      },
    },
  };
  const database = { $transaction: async (work) => work(transaction) };
  assert.equal(await coalesceResolvedDelivery(database, claim), true);
  assert.equal(updates[0].data.coalescedEventId, "resolved-event");
  assert.equal(updates[1].data.status, "SUPPRESSED");
  assert.equal(updates[1].data.terminalReason, "COALESCED_WITH_OPENING");
});

test("an opening delivery with a previous attempt is never coalesced", async () => {
  let transactions = 0;
  const database = {
    $transaction: async () => void (transactions += 1),
  };
  assert.equal(
    await coalesceResolvedDelivery(database, { ...claim, attemptCount: 1 }),
    false,
  );
  assert.equal(transactions, 0);
});
