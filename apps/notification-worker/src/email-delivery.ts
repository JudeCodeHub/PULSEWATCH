import { randomUUID } from "node:crypto";
import {
  createLocalSmtpSender,
  type AccountEmail,
} from "@pulsewatch/api/email-provider";
import { decryptMonitorHeaders } from "@pulsewatch/api/probe";
import type { DatabaseClient, Prisma } from "@pulsewatch/database";
import type { ClaimedDelivery } from "./delivery-claim.js";

export interface EmailProviderResult {
  providerReference: string | null;
}

export type EmailProvider = (
  email: AccountEmail,
) => Promise<EmailProviderResult>;

interface IncidentEmailPayload {
  incidentId: string;
  workspaceId: string;
  monitorId: string;
  eventType: "OPENED" | "RESOLVED";
  occurredAt: string;
  payloadVersion: 1;
}

function incidentPayload(value: Prisma.JsonValue): IncidentEmailPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_NOTIFICATION_PAYLOAD");
  }
  const payload = value as Record<string, Prisma.JsonValue | undefined>;
  if (
    typeof payload.incidentId !== "string" ||
    typeof payload.workspaceId !== "string" ||
    typeof payload.monitorId !== "string" ||
    !["OPENED", "RESOLVED"].includes(String(payload.eventType)) ||
    typeof payload.occurredAt !== "string" ||
    payload.payloadVersion !== 1 ||
    !Number.isFinite(Date.parse(payload.occurredAt))
  ) {
    throw new Error("INVALID_NOTIFICATION_PAYLOAD");
  }
  return payload as unknown as IncidentEmailPayload;
}

export function renderIncidentEmail(
  eventId: string,
  rawPayload: Prisma.JsonValue,
  webOrigin: string,
  resolvedPayload?: Prisma.JsonValue | null,
): AccountEmail {
  const payload = incidentPayload(rawPayload);
  const resolved = resolvedPayload ? incidentPayload(resolvedPayload) : null;
  if (resolved && resolved.incidentId !== payload.incidentId) {
    throw new Error("MISMATCHED_COALESCED_EVENT");
  }
  const opened = payload.eventType === "OPENED";
  const incidentUrl = new URL(
    `/workspaces/${encodeURIComponent(payload.workspaceId)}/incidents/${encodeURIComponent(payload.incidentId)}`,
    webOrigin,
  ).toString();
  const state = resolved
    ? "outage and recovery"
    : opened
      ? "opened"
      : "resolved";
  return {
    to: "",
    subject: `PulseWatch incident ${state}`,
    text: [
      `An incident was ${state} in PulseWatch.`,
      "",
      `Event: ${eventId}`,
      `Incident: ${payload.incidentId}`,
      `Monitor: ${payload.monitorId}`,
      `Occurred at: ${new Date(payload.occurredAt).toISOString()}`,
      ...(resolved
        ? [`Resolved at: ${new Date(resolved.occurredAt).toISOString()}`]
        : []),
      `Status: ${opened && !resolved ? "OPEN" : "RESOLVED"}`,
      "",
      `View incident: ${incidentUrl}`,
    ].join("\n"),
  };
}

export function createLocalEmailProvider(options: {
  host: string;
  port: number;
  from: string;
}): EmailProvider {
  const send = createLocalSmtpSender(options);
  return async (email) => {
    await send(email);
    return { providerReference: `local-smtp:${randomUUID()}` };
  };
}

export async function processClaimedEmailDelivery(
  database: DatabaseClient,
  claim: ClaimedDelivery,
  provider: EmailProvider,
  options: { webOrigin: string; now?: () => Date },
): Promise<void> {
  const delivery = await database.notificationDelivery.findFirst({
    where: {
      id: claim.id,
      workspaceId: claim.workspaceId,
      claimToken: claim.claimToken,
    },
    select: {
      id: true,
      event: { select: { id: true, payload: true } },
      coalescedEvent: { select: { payload: true } },
      destination: {
        select: {
          id: true,
          type: true,
          enabled: true,
          deletedAt: true,
          verifiedAt: true,
          encryptedConfig: true,
          keyVersion: true,
        },
      },
    },
  });
  if (!delivery) throw new Error("DELIVERY_CLAIM_LOST");
  if (delivery.destination.type !== "EMAIL") {
    throw new Error("UNSUPPORTED_DESTINATION_TYPE");
  }
  if (
    !delivery.destination.enabled ||
    delivery.destination.deletedAt ||
    !delivery.destination.verifiedAt
  ) {
    await database.notificationDelivery.updateMany({
      where: { id: claim.id, claimToken: claim.claimToken },
      data: {
        status: "SUPPRESSED",
        terminalReason: !delivery.destination.verifiedAt
          ? "DESTINATION_UNVERIFIED"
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
  const email = renderIncidentEmail(
    delivery.event.id,
    delivery.event.payload,
    options.webOrigin,
    delivery.coalescedEvent?.payload,
  );
  email.to = config.email ?? "";
  const startedAt = (options.now ?? (() => new Date()))();
  const result = await provider(email);
  const completedAt = (options.now ?? (() => new Date()))();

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
        safeResponseCode: "EMAIL_ACCEPTED",
        providerReference: result.providerReference,
      },
    });
  });
}
