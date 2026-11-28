import assert from "node:assert/strict";
import test from "node:test";
import { AlertDestinationManagementService } from "../dist/alerts/alert-destination-management.service.js";
import { EmailDestinationService } from "../dist/alerts/email-destination.service.js";
import { encryptMonitorHeaders } from "../dist/monitors/monitor-secret.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 10).toString("base64"),
});
process.env.ACCOUNT_EMAIL_KEY = Buffer.alloc(32, 11).toString("base64");

const workspaceId = "22222222-2222-4222-8222-222222222222";

test("destination creation locks the workspace before enforcing its quota", async () => {
  const calls = [];
  const service = new EmailDestinationService({
    db: {
      $transaction: async (work) =>
        work({
          $executeRaw: async () => void calls.push("lock"),
          alertDestination: {
            count: async () => {
              calls.push("count");
              return 5;
            },
          },
        }),
    },
  });
  await assert.rejects(
    service.create(
      workspaceId,
      "actor-id",
      "Sixth",
      "sixth@example.com",
      "request-id",
    ),
    (error) => error.getStatus() === 409,
  );
  assert.deepEqual(calls, ["lock", "count"]);
});

test("concurrent destination creation cannot race past the workspace quota", async () => {
  let count = 4;
  let release = Promise.resolve();
  const database = {
    db: {
      $transaction: async (work) => {
        const previous = release;
        let unlock;
        release = new Promise((resolve) => void (unlock = resolve));
        await previous;
        try {
          return await work({
            $executeRaw: async () => undefined,
            alertDestination: {
              count: async () => count,
              create: async ({ data }) => {
                count += 1;
                return {
                  id: data.id,
                  name: data.name,
                  type: "EMAIL",
                  enabled: true,
                  verifiedAt: null,
                  version: 1,
                  createdAt: new Date(),
                };
              },
            },
            destinationVerificationToken: {
              create: async () => ({ id: crypto.randomUUID() }),
            },
            outboxEvent: { create: async () => ({ id: crypto.randomUUID() }) },
            auditLog: { create: async () => ({ id: crypto.randomUUID() }) },
          });
        } finally {
          unlock();
        }
      },
    },
  };
  const service = new EmailDestinationService(database);
  const results = await Promise.allSettled([
    service.create(
      workspaceId,
      "actor-id",
      "Fifth",
      "fifth@example.com",
      "request-1",
    ),
    service.create(
      workspaceId,
      "actor-id",
      "Sixth",
      "sixth@example.com",
      "request-2",
    ),
  ]);
  assert.equal(
    results.filter(({ status }) => status === "fulfilled").length,
    1,
  );
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(count, 5);
});

test("destination updates are tenant scoped and audited", async () => {
  let update;
  let audit;
  let suppression;
  const encrypted = encryptMonitorHeaders(
    { email: "alerts@example.com" },
    `alert-destination:${workspaceId}:destination-id`,
  );
  const service = new AlertDestinationManagementService({
    db: {
      $transaction: async (work) =>
        work({
          alertDestination: {
            updateMany: async (input) => {
              update = input;
              return { count: 1 };
            },
            findFirstOrThrow: async () => ({
              id: "destination-id",
              name: "Renamed",
              type: "EMAIL",
              enabled: false,
              verifiedAt: null,
              version: 2,
              createdAt: new Date(),
              updatedAt: new Date(),
              encryptedConfig: encrypted.ciphertext,
              keyVersion: encrypted.keyVersion,
            }),
          },
          notificationDelivery: {
            updateMany: async (input) => {
              suppression = input;
              return { count: 2 };
            },
          },
          auditLog: { create: async (input) => void (audit = input) },
        }),
    },
  });
  const result = await service.update(
    workspaceId,
    "destination-id",
    "actor-id",
    { name: "Renamed", enabled: false },
    "request-id",
  );
  assert.equal(update.where.workspaceId, workspaceId);
  assert.deepEqual(update.data.version, { increment: 1 });
  assert.ok(audit);
  assert.equal(result.emailMasked, "a***@example.com");
  assert.deepEqual(suppression.where.status.in, ["PENDING", "RETRYING"]);
  assert.equal(suppression.data.status, "SUPPRESSED");
  assert.equal(suppression.data.terminalReason, "DESTINATION_DISABLED");
});

test("destination deletion is soft, disabled, and tenant scoped", async () => {
  let update;
  let suppression;
  const service = new AlertDestinationManagementService({
    db: {
      $transaction: async (work) =>
        work({
          alertDestination: {
            updateMany: async (input) => {
              update = input;
              return { count: 1 };
            },
          },
          notificationDelivery: {
            updateMany: async (input) => {
              suppression = input;
              return { count: 2 };
            },
          },
          auditLog: { create: async () => ({ id: "audit-id" }) },
        }),
    },
  });
  assert.deepEqual(
    await service.remove(
      workspaceId,
      "destination-id",
      "actor-id",
      "request-id",
      new Date("2026-01-01T00:00:00.000Z"),
    ),
    { deleted: true },
  );
  assert.equal(update.where.workspaceId, workspaceId);
  assert.equal(update.data.enabled, false);
  assert.equal(update.data.deletedAt.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(suppression.data.status, "SUPPRESSED");
  assert.equal(suppression.data.terminalReason, "DESTINATION_DELETED");
});
