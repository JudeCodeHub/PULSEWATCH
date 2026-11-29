import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptMonitorHeaders,
  encryptMonitorHeaders,
} from "../dist/monitors/monitor-secret.js";
import {
  canonicalizeWebhookUrl,
  WebhookDestinationService,
} from "../dist/alerts/webhook-destination.service.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 9).toString("base64"),
});

const workspaceId = "22222222-2222-4222-8222-222222222222";

test("webhook creation stores an encrypted URL and generated signing secret", async () => {
  let write;
  const transaction = {
    $executeRaw: async () => undefined,
    alertDestination: {
      count: async () => 0,
      create: async (input) => {
        write = input.data;
        return {
          id: input.data.id,
          name: input.data.name,
          type: "WEBHOOK",
          enabled: true,
          verifiedAt: null,
          version: 1,
          createdAt: new Date(),
        };
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new WebhookDestinationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const result = await service.create(
    workspaceId,
    "actor-id",
    "Pager",
    "https://hooks.example.com/incidents?token=private",
    "request-id",
  );
  const config = decryptMonitorHeaders(
    write.encryptedConfig,
    write.keyVersion,
    `alert-destination:${workspaceId}:${write.id}`,
  );
  assert.equal(config.url, "https://hooks.example.com/incidents?token=private");
  assert.equal(config.signingSecret.length, 43);
  assert.equal(JSON.stringify(write).includes("private"), false);
  assert.equal(result.urlMasked.includes("private"), false);
  assert.equal(result.hasSigningSecret, true);
  assert.equal(result.signingSecret, config.signingSecret);
  assert.equal(result.signingKeyVersion, 1);
});

test("signing-secret rotation is serialized, encrypted, and disclosed once", async () => {
  const destinationId = "33333333-3333-4333-8333-333333333333";
  const context = `alert-destination:${workspaceId}:${destinationId}`;
  const current = encryptMonitorHeaders(
    {
      url: "https://hooks.example.com/events",
      signingSecret: Buffer.alloc(32, 1).toString("base64url"),
    },
    context,
  );
  let update;
  let audit;
  const transaction = {
    $executeRaw: async () => undefined,
    alertDestination: {
      findFirst: async () => ({
        id: destinationId,
        encryptedConfig: current.ciphertext,
        keyVersion: current.keyVersion,
        version: 4,
      }),
      update: async (input) => {
        update = input;
        return { version: 5 };
      },
    },
    auditLog: {
      create: async (input) => void (audit = input.data),
    },
  };
  const service = new WebhookDestinationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const result = await service.rotateSigningSecret(
    workspaceId,
    destinationId,
    "actor-id",
    "request-id",
    new Date("2026-01-01T00:00:00.000Z"),
  );
  const rotated = decryptMonitorHeaders(
    update.data.encryptedConfig,
    update.data.keyVersion,
    context,
  );
  assert.equal(rotated.url, "https://hooks.example.com/events");
  assert.equal(rotated.signingSecret, result.signingSecret);
  assert.notEqual(
    rotated.signingSecret,
    Buffer.alloc(32, 1).toString("base64url"),
  );
  assert.equal(result.signingKeyVersion, 5);
  assert.equal(audit.action, "alert_destination.signing_secret_rotated");
});

test("webhook URLs require safe HTTPS destinations", () => {
  for (const url of [
    "http://hooks.example.com/path",
    "https://user:pass@hooks.example.com/path",
    "https://hooks.example.com:8443/path",
    "https://127.0.0.1/path",
    "https://hooks.example.com/path#secret",
  ]) {
    assert.throws(
      () => canonicalizeWebhookUrl(url),
      (error) => error.getStatus() === 400,
    );
  }
});

test("webhook reads expose only masked credential metadata", async () => {
  let stored;
  const transaction = {
    $executeRaw: async () => undefined,
    alertDestination: {
      count: async () => 0,
      create: async ({ data }) => {
        stored = data;
        return { id: data.id, name: data.name, type: "WEBHOOK", enabled: true };
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const database = { db: { $transaction: async (work) => work(transaction) } };
  const service = new WebhookDestinationService(database);
  await service.create(
    workspaceId,
    "actor-id",
    "Pager",
    "https://hooks.example.com/path?key=secret",
    "request-id",
  );
  database.db.alertDestination = {
    findFirst: async () => ({
      ...stored,
      enabled: true,
      verifiedAt: null,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
  };
  const result = await service.get(workspaceId, stored.id);
  assert.equal(result.urlMasked.includes("secret"), false);
  assert.equal(result.hasSigningSecret, true);
  assert.equal("encryptedConfig" in result, false);
  assert.equal("keyVersion" in result, false);
  assert.equal("signingSecret" in result, false);
});
