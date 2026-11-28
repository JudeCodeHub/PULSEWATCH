import assert from "node:assert/strict";
import test from "node:test";
import {
  EmailDestinationService,
  hashDestinationVerificationToken,
} from "../dist/alerts/email-destination.service.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 7).toString("base64"),
});
process.env.ACCOUNT_EMAIL_KEY = Buffer.alloc(32, 8).toString("base64");

const workspaceId = "22222222-2222-4222-8222-222222222222";

test("email destination creation stores encrypted config and verification intent", async () => {
  const writes = { destination: null, token: null, outbox: null };
  const transaction = {
    $executeRaw: async () => undefined,
    alertDestination: {
      count: async () => 0,
      create: async (input) => {
        writes.destination = input;
        return {
          id: input.data.id,
          name: input.data.name,
          type: "EMAIL",
          enabled: true,
          verifiedAt: null,
          version: 1,
          createdAt: new Date(),
        };
      },
    },
    destinationVerificationToken: {
      create: async (input) => {
        writes.token = input;
        return { id: "44444444-4444-4444-8444-444444444444" };
      },
    },
    outboxEvent: {
      create: async (input) => void (writes.outbox = input),
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new EmailDestinationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const result = await service.create(
    workspaceId,
    "actor-id",
    "On-call",
    " Alerts@Example.COM ",
    "request-id",
    new Date("2026-01-01T00:00:00.000Z"),
  );
  assert.equal(writes.destination.data.verifiedAt, null);
  assert.ok(writes.destination.data.encryptedConfig instanceof Uint8Array);
  assert.equal(
    JSON.stringify(writes.destination.data).includes("alerts@example.com"),
    false,
  );
  assert.equal(writes.token.data.tokenHash.length, 64);
  assert.equal(writes.outbox.data.kind, "destination.verify-email");
  assert.equal(writes.outbox.data.payload.to, "alerts@example.com");
  assert.equal("token" in writes.outbox.data.payload, false);
  assert.equal(result.emailMasked, "a***@example.com");
  assert.equal(result.verifiedAt, null);
});

test("verification consumes one unexpired token and verifies the destination", async () => {
  const rawToken = "destination-verification-token-value";
  let consumedWhere;
  let verifiedData;
  const transaction = {
    destinationVerificationToken: {
      findUnique: async ({ where }) => {
        assert.equal(
          where.tokenHash,
          hashDestinationVerificationToken(rawToken),
        );
        return { id: "token-id", destinationId: "destination-id" };
      },
      updateMany: async ({ where }) => {
        consumedWhere = where;
        return { count: 1 };
      },
    },
    alertDestination: {
      updateMany: async ({ data }) => {
        verifiedData = data;
        return { count: 1 };
      },
    },
  };
  const service = new EmailDestinationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const now = new Date("2026-01-01T00:00:00.000Z");
  assert.deepEqual(await service.verify(rawToken, now), { verified: true });
  assert.equal(consumedWhere.usedAt, null);
  assert.deepEqual(consumedWhere.expiresAt, { gt: now });
  assert.equal(verifiedData.verifiedAt, now);
});

test("expired or reused verification tokens are rejected", async () => {
  const service = new EmailDestinationService({
    db: {
      $transaction: async (work) =>
        work({
          destinationVerificationToken: {
            findUnique: async () => ({
              id: "token-id",
              destinationId: "destination-id",
            }),
            updateMany: async () => ({ count: 0 }),
          },
        }),
    },
  });
  await assert.rejects(
    service.verify("expired-destination-token"),
    (error) => error.getStatus() === 400,
  );
});
