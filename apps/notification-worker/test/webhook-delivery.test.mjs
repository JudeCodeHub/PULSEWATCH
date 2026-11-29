import assert from "node:assert/strict";
import test from "node:test";
import { encryptMonitorHeaders } from "@pulsewatch/api/probe";
import { processClaimedWebhookDelivery } from "../dist/webhook-delivery.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 15).toString("base64"),
});

const workspaceId = "22222222-2222-4222-8222-222222222222";
const destinationId = "33333333-3333-4333-8333-333333333333";
const claim = {
  id: "44444444-4444-4444-8444-444444444444",
  workspaceId,
  eventId: "55555555-5555-4555-8555-555555555555",
  destinationId,
  attemptCount: 0,
  claimToken: "66666666-6666-4666-8666-666666666666",
  claimedAt: new Date("2026-01-01T00:00:00.000Z"),
  claimExpiresAt: new Date("2026-01-01T00:01:00.000Z"),
};

test("claimed webhook deliveries use the safe connector and complete ownership", async () => {
  const encrypted = encryptMonitorHeaders(
    {
      url: "https://hooks.example.com/events",
      signingSecret: Buffer.alloc(32, 16).toString("base64url"),
    },
    `alert-destination:${workspaceId}:${destinationId}`,
  );
  let outbound;
  let completion;
  let attempt;
  const database = {
    notificationDelivery: {
      findFirst: async () => ({
        event: {
          id: claim.eventId,
          payload: {
            incidentId: "77777777-7777-4777-8777-777777777777",
            workspaceId,
            monitorId: "88888888-8888-4888-8888-888888888888",
            monitorName: "Public API",
            eventType: "OPENED",
            occurredAt: "2026-01-01T00:00:00.000Z",
          },
        },
        destination: {
          id: destinationId,
          type: "WEBHOOK",
          enabled: true,
          deletedAt: null,
          encryptedConfig: encrypted.ciphertext,
          keyVersion: encrypted.keyVersion,
          version: 7,
        },
      }),
    },
    $transaction: async (work) =>
      work({
        notificationDelivery: {
          updateMany: async (input) => {
            completion = input;
            return { count: 1 };
          },
        },
        deliveryAttempt: {
          create: async (input) => void (attempt = input),
        },
      }),
  };
  const instants = [
    new Date("2026-01-01T00:00:01.000Z"),
    new Date("2026-01-01T00:00:01.050Z"),
  ];
  await processClaimedWebhookDelivery(
    database,
    claim,
    async (input) => {
      outbound = input;
      return { statusCode: 204, bodyBytes: 0, bodyTruncated: false };
    },
    () => instants.shift(),
  );
  assert.equal(outbound.url, "https://hooks.example.com/events");
  assert.equal(outbound.headers["x-pulsewatch-event-id"], claim.eventId);
  assert.equal(outbound.headers["x-pulsewatch-signing-key-version"], "7");
  assert.equal(completion.where.claimToken, claim.claimToken);
  assert.equal(completion.data.status, "SUCCEEDED");
  assert.equal(attempt.data.safeResponseCode, "HTTP_204");
  assert.equal(attempt.data.durationMs, 50);
});
