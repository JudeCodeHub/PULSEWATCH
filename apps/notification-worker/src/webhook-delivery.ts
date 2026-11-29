import { sendWebhookSafely } from "@pulsewatch/api/webhook-connector";
import { decryptMonitorHeaders } from "@pulsewatch/api/probe";
import type { DatabaseClient } from "@pulsewatch/database";
import type { ClaimedDelivery } from "./delivery-claim.js";
import { createSignedWebhookRequest } from "./webhook-payload.js";

export type WebhookSender = typeof sendWebhookSafely;

export class WebhookHttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly retryAfter: string | null,
  ) {
    super("Webhook returned a non-success HTTP status.");
    this.name = "WebhookHttpError";
  }
}

export async function processClaimedWebhookDelivery(
  database: DatabaseClient,
  claim: ClaimedDelivery,
  send: WebhookSender = sendWebhookSafely,
  now: () => Date = () => new Date(),
): Promise<void> {
  const delivery = await database.notificationDelivery.findFirst({
    where: {
      id: claim.id,
      workspaceId: claim.workspaceId,
      claimToken: claim.claimToken,
    },
    select: {
      event: { select: { id: true, payload: true } },
      coalescedEvent: { select: { payload: true } },
      destination: {
        select: {
          id: true,
          type: true,
          enabled: true,
          deletedAt: true,
          encryptedConfig: true,
          keyVersion: true,
          version: true,
        },
      },
    },
  });
  if (!delivery) throw new Error("DELIVERY_CLAIM_LOST");
  if (delivery.destination.type !== "WEBHOOK") {
    throw new Error("UNSUPPORTED_DESTINATION_TYPE");
  }
  if (!delivery.destination.enabled || delivery.destination.deletedAt) {
    await database.notificationDelivery.updateMany({
      where: { id: claim.id, claimToken: claim.claimToken },
      data: {
        status: "SUPPRESSED",
        terminalReason: delivery.destination.deletedAt
          ? "DESTINATION_DELETED"
          : "DESTINATION_DISABLED",
        claimToken: null,
        claimedAt: null,
        claimExpiresAt: null,
      },
    });
    return;
  }

  const config = decryptMonitorHeaders(
    delivery.destination.encryptedConfig,
    delivery.destination.keyVersion,
    `alert-destination:${claim.workspaceId}:${delivery.destination.id}`,
  );
  const startedAt = now();
  const request = createSignedWebhookRequest({
    eventId: delivery.event.id,
    payload: delivery.event.payload,
    signingSecret: config.signingSecret ?? "",
    timestamp: startedAt,
    signingKeyVersion: delivery.destination.version,
    ...(delivery.coalescedEvent
      ? { coalescedPayload: delivery.coalescedEvent.payload }
      : {}),
  });
  const response = await send({
    url: config.url ?? "",
    rawBody: request.rawBody,
    headers: request.headers,
    timeoutMs: 10_000,
  });
  if (response.statusCode < 200 || response.statusCode > 299) {
    throw new WebhookHttpError(response.statusCode, response.retryAfter);
  }
  const completedAt = now();
  await database.$transaction(async (transaction) => {
    const completed = await transaction.notificationDelivery.updateMany({
      where: { id: claim.id, claimToken: claim.claimToken },
      data: {
        status: "SUCCEEDED",
        attemptCount: { increment: 1 },
        terminalReason: null,
        claimToken: null,
        claimedAt: null,
        claimExpiresAt: null,
      },
    });
    if (completed.count !== 1) throw new Error("DELIVERY_CLAIM_LOST");
    await transaction.deliveryAttempt.create({
      data: {
        deliveryId: claim.id,
        outcome: "SUCCEEDED",
        attemptedAt: completedAt,
        durationMs: Math.max(0, completedAt.getTime() - startedAt.getTime()),
        safeResponseCode: `HTTP_${response.statusCode}`,
        providerReference: null,
      },
    });
  });
}
