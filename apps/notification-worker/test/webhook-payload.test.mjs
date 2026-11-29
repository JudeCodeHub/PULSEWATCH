import assert from "node:assert/strict";
import { createHmac, timingSafeEqual } from "node:crypto";
import test from "node:test";
import {
  createSignedWebhookRequest,
  WEBHOOK_SCHEMA_VERSION,
} from "../dist/webhook-payload.js";

const secret = Buffer.alloc(32, 14).toString("base64url");
const eventId = "11111111-1111-4111-8111-111111111111";
const payload = {
  incidentId: "22222222-2222-4222-8222-222222222222",
  workspaceId: "33333333-3333-4333-8333-333333333333",
  monitorId: "44444444-4444-4444-8444-444444444444",
  monitorName: "Public API",
  eventType: "OPENED",
  occurredAt: "2026-01-01T00:00:00.000Z",
};
const timestamp = new Date("2026-01-01T00:00:05.999Z");

function expectedSignature(rawBody) {
  return createHmac("sha256", Buffer.from(secret, "base64url"))
    .update("1767225605.", "utf8")
    .update(rawBody)
    .digest("hex");
}

test("webhook requests contain a stable event ID and versioned safe body", () => {
  const signed = createSignedWebhookRequest({
    eventId,
    payload,
    signingSecret: secret,
    timestamp,
  });
  const body = JSON.parse(signed.rawBody.toString("utf8"));
  assert.equal(body.schemaVersion, WEBHOOK_SCHEMA_VERSION);
  assert.equal(body.eventId, eventId);
  assert.equal(body.eventType, "incident.opened");
  assert.equal(body.monitor.name, "Public API");
  assert.equal(body.incident.status, "OPEN");
  assert.equal(signed.headers["x-pulsewatch-event-id"], eventId);
  assert.equal(signed.headers["x-pulsewatch-schema-version"], "1");
  assert.equal(signed.headers["x-pulsewatch-timestamp"], "1767225605");
});

test("HMAC covers the timestamp and exact raw body bytes", () => {
  const signed = createSignedWebhookRequest({
    eventId,
    payload,
    signingSecret: secret,
    timestamp,
  });
  const actual = Buffer.from(
    signed.headers["x-pulsewatch-signature"].slice(3),
    "hex",
  );
  const expected = Buffer.from(expectedSignature(signed.rawBody), "hex");
  assert.equal(timingSafeEqual(actual, expected), true);

  const changedBody = Buffer.concat([signed.rawBody, Buffer.from(" ")]);
  const changed = Buffer.from(expectedSignature(changedBody), "hex");
  assert.equal(timingSafeEqual(actual, changed), false);
  const wrongTimestamp = createHmac("sha256", Buffer.from(secret, "base64url"))
    .update("1767225606.", "utf8")
    .update(signed.rawBody)
    .digest();
  assert.equal(timingSafeEqual(actual, wrongTimestamp), false);
});

test("resolved webhooks use the same schema with resolved semantics", () => {
  const signed = createSignedWebhookRequest({
    eventId,
    payload: { ...payload, eventType: "RESOLVED" },
    signingSecret: secret,
    timestamp,
  });
  const body = JSON.parse(signed.rawBody.toString("utf8"));
  assert.equal(body.eventType, "incident.resolved");
  assert.equal(body.incident.status, "RESOLVED");
});

test("coalesced webhooks retain the opening event ID and add recovery", () => {
  const signed = createSignedWebhookRequest({
    eventId,
    payload,
    coalescedPayload: {
      ...payload,
      eventType: "RESOLVED",
      occurredAt: "2026-01-01T00:05:00.000Z",
    },
    signingSecret: secret,
    timestamp,
  });
  const body = JSON.parse(signed.rawBody.toString("utf8"));
  assert.equal(body.eventId, eventId);
  assert.equal(body.eventType, "incident.opened_and_resolved");
  assert.equal(body.incident.status, "RESOLVED");
  assert.equal(body.resolvedAt, "2026-01-01T00:05:00.000Z");
});
