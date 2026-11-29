import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyDeliveryFailure,
  handleDeliveryFailure,
  MAX_RETRY_AFTER_MS,
} from "../dist/retry-policy.js";
import { WebhookHttpError } from "../dist/webhook-delivery.js";

const now = new Date("2026-01-01T00:00:00.000Z");
const claim = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  eventId: "33333333-3333-4333-8333-333333333333",
  destinationId: "44444444-4444-4444-8444-444444444444",
  attemptCount: 0,
  createdAt: now,
  claimToken: "55555555-5555-4555-8555-555555555555",
  claimedAt: now,
  claimExpiresAt: new Date(now.getTime() + 60_000),
};

test("timeouts and 5xx responses use configured jittered backoff", () => {
  const timeout = Object.assign(new Error("deadline"), {
    name: "OutboundLimitError",
    code: "DEADLINE_EXCEEDED",
  });
  const timeoutDecision = classifyDeliveryFailure(timeout, 0, now, () => 0.5);
  assert.equal(timeoutDecision.retryable, true);
  assert.equal(timeoutDecision.safeReason, "DELIVERY_TIMEOUT");
  assert.equal(timeoutDecision.retryAt.getTime() - now.getTime(), 5_000);

  const serverDecision = classifyDeliveryFailure(
    new WebhookHttpError(503, null),
    1,
    now,
    () => 0.5,
  );
  assert.equal(serverDecision.retryable, true);
  assert.equal(serverDecision.retryAt.getTime() - now.getTime(), 30_000);
});

test("429 Retry-After is honored but bounded", () => {
  const decision = classifyDeliveryFailure(
    new WebhookHttpError(429, "999999"),
    0,
    now,
    () => 0.5,
  );
  assert.equal(decision.retryable, true);
  assert.equal(decision.retryAt.getTime() - now.getTime(), MAX_RETRY_AFTER_MS);
});

test("non-timeout 4xx responses terminate without another schedule", () => {
  const decision = classifyDeliveryFailure(
    new WebhookHttpError(400, "120"),
    0,
    now,
    () => 0.5,
  );
  assert.deepEqual(decision, {
    retryable: false,
    retryAt: null,
    safeReason: "HTTP_400",
  });
});

test("failure scheduling is claim-owned and clears the lease", async () => {
  let mutation;
  let attempt;
  const database = {
    $transaction: async (work) =>
      work({
        notificationDelivery: {
          updateMany: async (input) => {
            mutation = input;
            return { count: 1 };
          },
        },
        deliveryAttempt: {
          create: async (input) => void (attempt = input),
        },
      }),
  };
  assert.equal(
    await handleDeliveryFailure(
      database,
      claim,
      new WebhookHttpError(500, null),
      { now, random: () => 0.5 },
    ),
    true,
  );
  assert.deepEqual(mutation.where, {
    id: claim.id,
    claimToken: claim.claimToken,
  });
  assert.equal(mutation.data.status, "RETRYING");
  assert.deepEqual(mutation.data.attemptCount, { increment: 1 });
  assert.equal(mutation.data.nextAttemptAt.getTime() - now.getTime(), 5_000);
  assert.equal(mutation.data.claimToken, null);
  assert.equal(attempt.data.outcome, "RETRYABLE_FAILURE");
  assert.equal(attempt.data.safeResponseCode, "HTTP_500");
});

test("the fourth attempt terminates and persists a safe provider reference", async () => {
  let mutation;
  let attempt;
  const database = {
    $transaction: async (work) =>
      work({
        notificationDelivery: {
          updateMany: async (input) => {
            mutation = input;
            return { count: 1 };
          },
        },
        deliveryAttempt: {
          create: async (input) => void (attempt = input),
        },
      }),
  };
  const providerError = Object.assign(new Error("provider unavailable"), {
    providerReference: "sandbox-reference",
  });
  await handleDeliveryFailure(
    database,
    { ...claim, attemptCount: 3 },
    providerError,
    { now: new Date(now.getTime() + 2_000), random: () => 0.5 },
  );
  assert.equal(mutation.data.status, "FAILED");
  assert.equal(mutation.data.terminalReason, "ATTEMPT_LIMIT_REACHED");
  assert.equal(attempt.data.outcome, "PERMANENT_FAILURE");
  assert.equal(attempt.data.providerReference, "sandbox-reference");
});

test("retries cannot extend beyond the fifteen-minute delivery lifetime", async () => {
  let mutation;
  const database = {
    $transaction: async (work) =>
      work({
        notificationDelivery: {
          updateMany: async (input) => {
            mutation = input;
            return { count: 1 };
          },
        },
        deliveryAttempt: { create: async () => ({ id: "attempt-id" }) },
      }),
  };
  await handleDeliveryFailure(
    database,
    claim,
    new WebhookHttpError(429, "900"),
    {
      now: new Date(now.getTime() + 14 * 60_000),
      random: () => 0.5,
    },
  );
  assert.equal(mutation.data.status, "FAILED");
  assert.equal(mutation.data.terminalReason, "DELIVERY_LIFETIME_EXCEEDED");
});
