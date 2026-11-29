import { createHmac } from "node:crypto";
import type { Prisma } from "@pulsewatch/database";

export const WEBHOOK_SCHEMA_VERSION = 1 as const;

interface NotificationPayload {
  incidentId: string;
  workspaceId: string;
  monitorId: string;
  monitorName: string;
  eventType: "OPENED" | "RESOLVED";
  occurredAt: string;
}

export interface SignedWebhookRequest {
  rawBody: Buffer;
  headers: Readonly<Record<string, string>>;
}

function notificationPayload(value: Prisma.JsonValue): NotificationPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_NOTIFICATION_PAYLOAD");
  }
  const payload = value as Record<string, Prisma.JsonValue | undefined>;
  if (
    typeof payload.incidentId !== "string" ||
    typeof payload.workspaceId !== "string" ||
    typeof payload.monitorId !== "string" ||
    typeof payload.monitorName !== "string" ||
    payload.monitorName.length < 1 ||
    !["OPENED", "RESOLVED"].includes(String(payload.eventType)) ||
    typeof payload.occurredAt !== "string" ||
    !Number.isFinite(Date.parse(payload.occurredAt))
  ) {
    throw new Error("INVALID_NOTIFICATION_PAYLOAD");
  }
  return payload as unknown as NotificationPayload;
}

export function createSignedWebhookRequest(input: {
  eventId: string;
  payload: Prisma.JsonValue;
  signingSecret: string;
  timestamp?: Date;
  coalescedPayload?: Prisma.JsonValue | null;
  signingKeyVersion?: number;
}): SignedWebhookRequest {
  const payload = notificationPayload(input.payload);
  const resolved = input.coalescedPayload
    ? notificationPayload(input.coalescedPayload)
    : null;
  if (resolved && resolved.incidentId !== payload.incidentId) {
    throw new Error("MISMATCHED_COALESCED_EVENT");
  }
  const eventType = resolved
    ? "incident.opened_and_resolved"
    : payload.eventType === "OPENED"
      ? "incident.opened"
      : "incident.resolved";
  const body = {
    schemaVersion: WEBHOOK_SCHEMA_VERSION,
    eventId: input.eventId,
    signingKeyVersion: input.signingKeyVersion ?? 1,
    eventType,
    occurredAt: new Date(payload.occurredAt).toISOString(),
    ...(resolved
      ? { resolvedAt: new Date(resolved.occurredAt).toISOString() }
      : {}),
    workspaceId: payload.workspaceId,
    incident: {
      id: payload.incidentId,
      status: payload.eventType === "OPENED" && !resolved ? "OPEN" : "RESOLVED",
    },
    monitor: {
      id: payload.monitorId,
      name: payload.monitorName,
    },
    summary: resolved
      ? `${payload.monitorName} opened an incident and recovered before the first notification attempt.`
      : payload.eventType === "OPENED"
        ? `${payload.monitorName} opened an incident.`
        : `${payload.monitorName} recovered and the incident was resolved.`,
  };
  const rawBody = Buffer.from(JSON.stringify(body), "utf8");
  const timestamp = Math.floor(
    (input.timestamp ?? new Date()).getTime() / 1_000,
  ).toString();
  const key = Buffer.from(input.signingSecret, "base64url");
  if (key.length !== 32) throw new Error("INVALID_WEBHOOK_SIGNING_SECRET");
  const signature = createHmac("sha256", key)
    .update(timestamp, "utf8")
    .update(".", "utf8")
    .update(rawBody)
    .digest("hex");
  return {
    rawBody,
    headers: Object.freeze({
      "content-type": "application/json",
      "user-agent": "PulseWatch-Webhook/1.0",
      "x-pulsewatch-event-id": input.eventId,
      "x-pulsewatch-schema-version": String(WEBHOOK_SCHEMA_VERSION),
      "x-pulsewatch-signing-key-version": String(input.signingKeyVersion ?? 1),
      "x-pulsewatch-timestamp": timestamp,
      "x-pulsewatch-signature": `v1=${signature}`,
    }),
  };
}
