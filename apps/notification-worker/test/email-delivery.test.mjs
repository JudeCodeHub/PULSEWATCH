import assert from "node:assert/strict";
import test from "node:test";
import { encryptMonitorHeaders } from "@pulsewatch/api/probe";
import {
  processClaimedEmailDelivery,
  renderIncidentEmail,
} from "../dist/email-delivery.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 13).toString("base64"),
});

const workspaceId = "22222222-2222-4222-8222-222222222222";
const destinationId = "33333333-3333-4333-8333-333333333333";
const eventId = "44444444-4444-4444-8444-444444444444";
const claim = {
  id: "55555555-5555-4555-8555-555555555555",
  workspaceId,
  eventId,
  destinationId,
  attemptCount: 0,
  claimToken: "66666666-6666-4666-8666-666666666666",
  claimedAt: new Date("2026-01-01T00:00:00.000Z"),
  claimExpiresAt: new Date("2026-01-01T00:01:00.000Z"),
};
const openedPayload = {
  incidentId: "77777777-7777-4777-8777-777777777777",
  workspaceId,
  monitorId: "88888888-8888-4888-8888-888888888888",
  eventType: "OPENED",
  occurredAt: "2026-01-01T00:00:00.000Z",
  payloadVersion: 1,
};

test("opened and resolved templates contain only intended stable fields", () => {
  const opened = renderIncidentEmail(
    eventId,
    openedPayload,
    "https://pulsewatch.example",
  );
  const resolved = renderIncidentEmail(
    eventId,
    { ...openedPayload, eventType: "RESOLVED" },
    "https://pulsewatch.example",
  );
  assert.equal(opened.subject, "PulseWatch incident opened");
  assert.match(opened.text, new RegExp(`Event: ${eventId}`, "u"));
  assert.match(opened.text, /Status: OPEN/u);
  assert.doesNotMatch(opened.text, /authorization|secret|monitor url/iu);
  assert.equal(resolved.subject, "PulseWatch incident resolved");
  assert.match(resolved.text, /Status: RESOLVED/u);

  const combined = renderIncidentEmail(
    eventId,
    openedPayload,
    "https://pulsewatch.example",
    {
      ...openedPayload,
      eventType: "RESOLVED",
      occurredAt: "2026-01-01T00:05:00.000Z",
    },
  );
  assert.equal(combined.subject, "PulseWatch incident outage and recovery");
  assert.match(combined.text, /Resolved at: 2026-01-01T00:05:00.000Z/u);
  assert.match(combined.text, /Status: RESOLVED/u);
});

test("verified email deliveries use the provider and complete their claim", async () => {
  const encrypted = encryptMonitorHeaders(
    { email: "alerts@example.com" },
    `alert-destination:${workspaceId}:${destinationId}`,
  );
  let sent;
  let completion;
  let attempt;
  const instants = [
    new Date("2026-01-01T00:00:01.000Z"),
    new Date("2026-01-01T00:00:01.125Z"),
  ];
  const database = {
    notificationDelivery: {
      findFirst: async () => ({
        id: claim.id,
        event: { id: eventId, payload: openedPayload },
        destination: {
          id: destinationId,
          type: "EMAIL",
          enabled: true,
          deletedAt: null,
          verifiedAt: new Date(),
          encryptedConfig: encrypted.ciphertext,
          keyVersion: encrypted.keyVersion,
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
  await processClaimedEmailDelivery(
    database,
    claim,
    async (email) => {
      sent = email;
      return { providerReference: "sandbox-message-1" };
    },
    {
      webOrigin: "https://pulsewatch.example",
      now: () => instants.shift(),
    },
  );
  assert.equal(sent.to, "alerts@example.com");
  assert.equal(completion.where.claimToken, claim.claimToken);
  assert.equal(completion.data.status, "SUCCEEDED");
  assert.equal(attempt.data.durationMs, 125);
  assert.equal(attempt.data.providerReference, "sandbox-message-1");
});

test("unverified email deliveries are suppressed without provider access", async () => {
  let sent = false;
  let suppression;
  const database = {
    notificationDelivery: {
      findFirst: async () => ({
        id: claim.id,
        event: { id: eventId, payload: openedPayload },
        destination: {
          id: destinationId,
          type: "EMAIL",
          enabled: true,
          deletedAt: null,
          verifiedAt: null,
          encryptedConfig: Buffer.alloc(0),
          keyVersion: 1,
        },
      }),
      updateMany: async (input) => {
        suppression = input;
        return { count: 1 };
      },
    },
  };
  await processClaimedEmailDelivery(
    database,
    claim,
    async () => {
      sent = true;
      return { providerReference: null };
    },
    { webOrigin: "https://pulsewatch.example" },
  );
  assert.equal(sent, false);
  assert.equal(suppression.data.status, "SUPPRESSED");
  assert.equal(suppression.data.terminalReason, "DESTINATION_UNVERIFIED");
});
