import assert from "node:assert/strict";
import test from "node:test";
import { AlertDestinationTestService } from "../dist/alerts/alert-destination-test.service.js";
import { encryptMonitorHeaders } from "../dist/monitors/monitor-secret.js";

process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({
  1: Buffer.alloc(32, 12).toString("base64"),
});

const workspaceId = "22222222-2222-4222-8222-222222222222";
const destinationId = "33333333-3333-4333-8333-333333333333";
const testedAt = new Date("2026-01-01T00:00:00.000Z");

function fixture(type, config, overrides = {}) {
  const encrypted = encryptMonitorHeaders(
    config,
    `alert-destination:${workspaceId}:${destinationId}`,
  );
  let audit;
  return {
    service: new AlertDestinationTestService(
      {
        db: {
          alertDestination: {
            findFirst: async () => ({
              id: destinationId,
              name: "Primary",
              type,
              enabled: true,
              verifiedAt: type === "EMAIL" ? testedAt : null,
              encryptedConfig: encrypted.ciphertext,
              keyVersion: encrypted.keyVersion,
              ...overrides,
            }),
          },
          $transaction: async (work) =>
            work({
              auditLog: {
                create: async (input) => void (audit = input.data),
              },
            }),
        },
      },
      {
        claimCooldown: async () => ({ allowed: true, retryAfter: 60 }),
      },
    ),
    audit: () => audit,
  };
}

test("verified email destinations send a test and record success", async () => {
  const setup = fixture("EMAIL", { email: "alerts@example.com" });
  let email;
  const result = await setup.service.test(
    workspaceId,
    destinationId,
    "actor-id",
    "request-id",
    {
      sendEmail: async (value) => void (email = value),
      now: () => testedAt,
    },
  );
  assert.equal(email.to, "alerts@example.com");
  assert.deepEqual(result, { successful: true, testedAt });
  assert.equal(setup.audit().action, "alert_destination.test_succeeded");
});

test("unverified email destinations cannot send tests", async () => {
  const setup = fixture(
    "EMAIL",
    { email: "alerts@example.com" },
    { verifiedAt: null },
  );
  let sent = false;
  await assert.rejects(
    setup.service.test(workspaceId, destinationId, "actor-id", "request-id", {
      sendEmail: async () => void (sent = true),
    }),
    (error) => error.getStatus() === 409,
  );
  assert.equal(sent, false);
});

test("webhook tests use the safe classified probe path and audit failures", async () => {
  const setup = fixture("WEBHOOK", {
    url: "https://hooks.example.com/test",
    signingSecret: "secret",
  });
  let outbound;
  await assert.rejects(
    setup.service.test(workspaceId, destinationId, "actor-id", "request-id", {
      executeWebhook: async (input) => {
        outbound = input;
        return {
          outcome: "SYSTEM_ERROR",
          failureCategory: "BLOCKED_TARGET",
          safeErrorCode: "TARGET_BLOCKED",
          statusCode: null,
          durationMs: null,
        };
      },
    }),
    (error) => error.getStatus() === 502,
  );
  assert.equal(outbound.url, "https://hooks.example.com/test");
  assert.equal(outbound.method, "GET");
  assert.equal(setup.audit().action, "alert_destination.test_failed");
});

test("destination tests enforce a per-destination cooldown", async () => {
  const setup = fixture("WEBHOOK", {
    url: "https://hooks.example.com/test",
    signingSecret: "secret",
  });
  setup.service.throttle = {
    claimCooldown: async () => ({ allowed: false, retryAfter: 42 }),
  };
  await assert.rejects(
    setup.service.test(workspaceId, destinationId, "actor-id", "request-id"),
    (error) => error.getStatus() === 429,
  );
});
