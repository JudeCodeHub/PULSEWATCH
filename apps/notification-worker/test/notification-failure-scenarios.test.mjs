import assert from "node:assert/strict";
import test from "node:test";
import { encryptMonitorHeaders } from "@pulsewatch/api/probe";
import { processClaimedEmailDelivery } from "../dist/email-delivery.js";
import { handleDeliveryFailure } from "../dist/retry-policy.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 17).toString("base64"),
});

const workspaceId = "22222222-2222-4222-8222-222222222222";
const destinationId = "33333333-3333-4333-8333-333333333333";
const createdAt = new Date("2026-01-01T00:00:00.000Z");
const claim = {
  id: "44444444-4444-4444-8444-444444444444",
  workspaceId,
  eventId: "55555555-5555-4555-8555-555555555555",
  destinationId,
  attemptCount: 0,
  createdAt,
  claimToken: "66666666-6666-4666-8666-666666666666",
  claimedAt: new Date("2026-01-01T00:00:01.000Z"),
  claimExpiresAt: new Date("2026-01-01T00:01:01.000Z"),
};
const eventPayload = {
  incidentId: "77777777-7777-4777-8777-777777777777",
  workspaceId,
  monitorId: "88888888-8888-4888-8888-888888888888",
  eventType: "OPENED",
  occurredAt: createdAt.toISOString(),
  payloadVersion: 1,
};

function deliveryRecord() {
  const encrypted = encryptMonitorHeaders(
    { email: "alerts@example.com" },
    `alert-destination:${workspaceId}:${destinationId}`,
  );
  return {
    id: claim.id,
    event: { id: claim.eventId, payload: eventPayload },
    destination: {
      id: destinationId,
      type: "EMAIL",
      enabled: true,
      deletedAt: null,
      verifiedAt: new Date(),
      encryptedConfig: encrypted.ciphertext,
      keyVersion: encrypted.keyVersion,
    },
  };
}

test("provider outage updates delivery state without touching the incident", async () => {
  let incidentTouched = false;
  let failureMutation;
  const database = {
    incident: new Proxy({}, { get: () => void (incidentTouched = true) }),
    notificationDelivery: { findFirst: async () => deliveryRecord() },
    $transaction: async (work) =>
      work({
        notificationDelivery: {
          updateMany: async (input) => {
            failureMutation = input;
            return { count: 1 };
          },
        },
        deliveryAttempt: { create: async () => ({ id: "attempt-id" }) },
      }),
  };
  let providerError;
  try {
    await processClaimedEmailDelivery(
      database,
      claim,
      async () => {
        throw new Error("provider unavailable");
      },
      { webOrigin: "https://pulsewatch.example" },
    );
  } catch (error) {
    providerError = error;
  }
  await handleDeliveryFailure(database, claim, providerError, {
    now: new Date("2026-01-01T00:00:02.000Z"),
    random: () => 0.5,
  });
  assert.equal(incidentTouched, false);
  assert.equal(failureMutation.data.status, "RETRYING");
});

test("crash after provider acceptance can cause an external duplicate", async () => {
  let transactionCount = 0;
  let providerAcceptances = 0;
  const attempts = [];
  const database = {
    notificationDelivery: { findFirst: async () => deliveryRecord() },
    $transaction: async (work) => {
      transactionCount += 1;
      if (transactionCount === 1) throw new Error("database connection lost");
      return work({
        notificationDelivery: {
          updateMany: async () => ({ count: 1 }),
        },
        deliveryAttempt: {
          create: async ({ data }) => void attempts.push(data),
        },
      });
    },
  };
  const provider = async () => {
    providerAcceptances += 1;
    return { providerReference: `accepted-${providerAcceptances}` };
  };
  let completionError;
  try {
    const times = [
      new Date("2026-01-01T00:00:01.000Z"),
      new Date("2026-01-01T00:00:01.100Z"),
    ];
    await processClaimedEmailDelivery(database, claim, provider, {
      webOrigin: "https://pulsewatch.example",
      now: () => times.shift(),
    });
  } catch (error) {
    completionError = error;
  }
  await handleDeliveryFailure(database, claim, completionError, {
    now: new Date("2026-01-01T00:00:02.000Z"),
    random: () => 0.5,
  });

  const retryClaim = {
    ...claim,
    attemptCount: 1,
    claimToken: "99999999-9999-4999-8999-999999999999",
    claimedAt: new Date("2026-01-01T00:00:07.000Z"),
  };
  const retryTimes = [
    new Date("2026-01-01T00:00:07.000Z"),
    new Date("2026-01-01T00:00:07.100Z"),
  ];
  await processClaimedEmailDelivery(database, retryClaim, provider, {
    webOrigin: "https://pulsewatch.example",
    now: () => retryTimes.shift(),
  });
  assert.equal(providerAcceptances, 2);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].outcome, "RETRYABLE_FAILURE");
  assert.equal(attempts[1].outcome, "SUCCEEDED");
});
