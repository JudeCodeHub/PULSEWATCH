import assert from "node:assert/strict";
import test from "node:test";

import {
  dispatchNextAccountEmail,
  encryptAccountEmailToken,
} from "../dist/auth/account-email-outbox.js";

const encryptionKey = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";

function fakeDatabase(event) {
  const updates = [];
  return {
    updates,
    client: {
      outboxEvent: {
        findFirst: async () => event,
        updateMany: async (input) => {
          updates.push(input);
          return { count: 1 };
        },
      },
    },
  };
}

const event = {
  id: "019abf24-5dc6-785b-a493-d749c1290fa3",
  kind: "account.verify-email",
  aggregateId: "019abf24-1732-7b8f-a7be-5c0b46d732aa",
  payload: {
    to: "owner@example.com",
    ...encryptAccountEmailToken("secret-verification-token", encryptionKey),
    expiresAt: "2026-11-21T00:00:00.000Z",
  },
  attemptCount: 0,
  retryAt: new Date("2026-11-20T00:00:00.000Z"),
  createdAt: new Date("2026-11-20T00:00:00.000Z"),
  dispatchedAt: null,
  lastErrorCode: null,
};

test("successful account email delivery marks its durable event dispatched", async () => {
  const database = fakeDatabase(event);
  const sent = [];
  const result = await dispatchNextAccountEmail(
    database.client,
    async (email) => sent.push(email),
    "http://localhost:3000",
    encryptionKey,
    new Date("2026-11-20T00:00:00.000Z"),
  );

  assert.equal(result, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "owner@example.com");
  assert.match(sent[0].text, /verify-email\?token=secret-verification-token/);
  assert.ok(database.updates[0].data.dispatchedAt instanceof Date);
  assert.equal(database.updates[0].data.lastErrorCode, null);
});

test("failed account email delivery remains pending with retry metadata", async () => {
  const database = fakeDatabase(event);
  const result = await dispatchNextAccountEmail(
    database.client,
    async () => {
      throw new Error("SMTP unavailable");
    },
    "http://localhost:3000",
    encryptionKey,
    new Date("2026-11-20T00:00:00.000Z"),
  );

  assert.equal(result, true);
  assert.equal(database.updates[0].data.attemptCount, 1);
  assert.equal(database.updates[0].data.lastErrorCode, "EMAIL_DELIVERY_FAILED");
  assert.equal(database.updates[0].data.dispatchedAt, undefined);
  assert.equal(
    database.updates[0].data.retryAt.toISOString(),
    "2026-11-20T00:00:02.000Z",
  );
});
