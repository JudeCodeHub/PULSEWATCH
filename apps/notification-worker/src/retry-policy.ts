import type { DatabaseClient } from "@pulsewatch/database";
import {
  DELIVERY_LIFETIME_MS,
  MAX_DELIVERY_ATTEMPTS,
  type ClaimedDelivery,
} from "./delivery-claim.js";
import { WebhookHttpError } from "./webhook-delivery.js";

export const RETRY_BACKOFF_MS = [5_000, 30_000, 120_000, 300_000] as const;
export const MAX_RETRY_AFTER_MS = 15 * 60_000;
const MIN_RETRY_DELAY_MS = 1_000;
const JITTER_RATIO = 0.2;

export interface DeliveryFailureDecision {
  retryable: boolean;
  retryAt: Date | null;
  safeReason: string;
}

function boundedRetryAfter(value: string | null, now: Date): number | null {
  if (!value) return null;
  const seconds = /^\d+$/u.test(value) ? Number(value) : Number.NaN;
  const delay = Number.isFinite(seconds)
    ? seconds * 1_000
    : Date.parse(value) - now.getTime();
  if (!Number.isFinite(delay) || delay <= 0) return null;
  return Math.min(Math.max(delay, MIN_RETRY_DELAY_MS), MAX_RETRY_AFTER_MS);
}

function jitteredBackoff(attemptCount: number, random: () => number) {
  const base =
    RETRY_BACKOFF_MS[Math.min(attemptCount, RETRY_BACKOFF_MS.length - 1)] ??
    300_000;
  const multiplier = 1 - JITTER_RATIO + random() * JITTER_RATIO * 2;
  return Math.max(MIN_RETRY_DELAY_MS, Math.round(base * multiplier));
}

export function classifyDeliveryFailure(
  error: unknown,
  attemptCount: number,
  now = new Date(),
  random: () => number = Math.random,
): DeliveryFailureDecision {
  if (error instanceof WebhookHttpError) {
    const retryable =
      error.statusCode === 408 ||
      error.statusCode === 429 ||
      error.statusCode >= 500;
    if (!retryable) {
      return {
        retryable: false,
        retryAt: null,
        safeReason: `HTTP_${error.statusCode}`,
      };
    }
    const retryAfter = boundedRetryAfter(error.retryAfter, now);
    const delay = retryAfter ?? jitteredBackoff(attemptCount, random);
    return {
      retryable: true,
      retryAt: new Date(now.getTime() + delay),
      safeReason: `HTTP_${error.statusCode}`,
    };
  }

  const code = (error as { code?: unknown } | undefined)?.code;
  const timeout =
    (error as { name?: unknown } | undefined)?.name === "OutboundLimitError" ||
    code === "DEADLINE_EXCEEDED" ||
    code === "ETIMEDOUT";
  return {
    retryable: true,
    retryAt: new Date(now.getTime() + jitteredBackoff(attemptCount, random)),
    safeReason: timeout ? "DELIVERY_TIMEOUT" : "PROVIDER_UNAVAILABLE",
  };
}

export async function handleDeliveryFailure(
  database: DatabaseClient,
  claim: ClaimedDelivery,
  error: unknown,
  options: { now?: Date; random?: () => number } = {},
): Promise<boolean> {
  const now = options.now ?? new Date();
  const decision = classifyDeliveryFailure(
    error,
    claim.attemptCount,
    now,
    options.random,
  );
  const nextAttemptCount = claim.attemptCount + 1;
  const lifetimeEndsAt = new Date(
    (claim.createdAt ?? claim.claimedAt).getTime() + DELIVERY_LIFETIME_MS,
  );
  const attemptLimitReached = nextAttemptCount >= MAX_DELIVERY_ATTEMPTS;
  const lifetimeExceeded =
    now >= lifetimeEndsAt ||
    (decision.retryAt !== null && decision.retryAt >= lifetimeEndsAt);
  const retryable =
    decision.retryable && !attemptLimitReached && !lifetimeExceeded;
  const terminalReason = attemptLimitReached
    ? "ATTEMPT_LIMIT_REACHED"
    : lifetimeExceeded
      ? "DELIVERY_LIFETIME_EXCEEDED"
      : retryable
        ? null
        : decision.safeReason;
  const providerReference =
    typeof (error as { providerReference?: unknown } | undefined)
      ?.providerReference === "string"
      ? (error as { providerReference: string }).providerReference.slice(0, 255)
      : null;

  return database.$transaction(async (transaction) => {
    const updated = await transaction.notificationDelivery.updateMany({
      where: { id: claim.id, claimToken: claim.claimToken },
      data: {
        status: retryable ? "RETRYING" : "FAILED",
        attemptCount: { increment: 1 },
        ...(retryable && decision.retryAt
          ? { nextAttemptAt: decision.retryAt }
          : {}),
        terminalReason,
        claimToken: null,
        claimedAt: null,
        claimExpiresAt: null,
      },
    });
    if (updated.count !== 1) return false;
    await transaction.deliveryAttempt.create({
      data: {
        deliveryId: claim.id,
        outcome: retryable ? "RETRYABLE_FAILURE" : "PERMANENT_FAILURE",
        attemptedAt: now,
        durationMs: Math.max(0, now.getTime() - claim.claimedAt.getTime()),
        safeResponseCode: decision.safeReason,
        providerReference,
      },
    });
    return true;
  });
}
