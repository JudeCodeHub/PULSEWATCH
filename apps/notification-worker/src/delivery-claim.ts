import { randomUUID } from "node:crypto";
import type { DatabaseClient } from "@pulsewatch/database";

export const DELIVERY_CLAIM_TTL_MS = 60_000;
export const MAX_DELIVERY_ATTEMPTS = 4;
export const DELIVERY_LIFETIME_MS = 15 * 60_000;

export interface ClaimedDelivery {
  id: string;
  workspaceId: string;
  eventId: string;
  destinationId: string;
  attemptCount: number;
  createdAt: Date;
  claimToken: string;
  claimedAt: Date;
  claimExpiresAt: Date;
}

export async function claimNextDelivery(
  database: DatabaseClient,
  now = new Date(),
  claimToken = randomUUID(),
): Promise<ClaimedDelivery | null> {
  const claimExpiresAt = new Date(now.getTime() + DELIVERY_CLAIM_TTL_MS);
  const lifetimeBoundary = new Date(now.getTime() - DELIVERY_LIFETIME_MS);
  await database.notificationDelivery.updateMany({
    where: {
      status: { in: ["PENDING", "RETRYING"] },
      attemptCount: { gte: MAX_DELIVERY_ATTEMPTS },
    },
    data: { status: "FAILED", terminalReason: "ATTEMPT_LIMIT_REACHED" },
  });
  await database.notificationDelivery.updateMany({
    where: {
      status: { in: ["PENDING", "RETRYING"] },
      createdAt: { lte: lifetimeBoundary },
    },
    data: { status: "FAILED", terminalReason: "DELIVERY_LIFETIME_EXCEEDED" },
  });
  const claimed = await database.$queryRaw<ClaimedDelivery[]>`
    WITH candidate AS (
      SELECT delivery.id
      FROM notification_deliveries AS delivery
      INNER JOIN notification_events AS event
        ON event.workspace_id = delivery.workspace_id
        AND event.id = delivery.event_id
      WHERE delivery.status IN ('PENDING', 'RETRYING')
        AND delivery.attempt_count < ${MAX_DELIVERY_ATTEMPTS}
        AND delivery.created_at > ${lifetimeBoundary}
        AND delivery.next_attempt_at <= ${now}
        AND (
          delivery.claim_expires_at IS NULL
          OR delivery.claim_expires_at <= ${now}
        )
        AND NOT EXISTS (
          SELECT 1
          FROM notification_deliveries AS earlier_delivery
          INNER JOIN notification_events AS earlier_event
            ON earlier_event.workspace_id = earlier_delivery.workspace_id
            AND earlier_event.id = earlier_delivery.event_id
          WHERE earlier_delivery.workspace_id = delivery.workspace_id
            AND earlier_delivery.destination_id = delivery.destination_id
            AND earlier_event.incident_id = event.incident_id
            AND earlier_event.transition_sequence < event.transition_sequence
            AND earlier_delivery.status IN ('PENDING', 'RETRYING')
        )
      ORDER BY delivery.next_attempt_at ASC, delivery.created_at ASC, delivery.id ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE notification_deliveries AS delivery
    SET claim_token = ${claimToken}::uuid,
        claimed_at = ${now},
        claim_expires_at = ${claimExpiresAt},
        updated_at = ${now}
    FROM candidate
    WHERE delivery.id = candidate.id
    RETURNING
      delivery.id,
      delivery.workspace_id AS "workspaceId",
      delivery.event_id AS "eventId",
      delivery.destination_id AS "destinationId",
      delivery.attempt_count AS "attemptCount",
      delivery.created_at AS "createdAt",
      delivery.claim_token AS "claimToken",
      delivery.claimed_at AS "claimedAt",
      delivery.claim_expires_at AS "claimExpiresAt"
  `;
  return claimed[0] ?? null;
}

export async function releaseDeliveryClaim(
  database: DatabaseClient,
  claim: Pick<ClaimedDelivery, "id" | "claimToken">,
  retryAt: Date,
): Promise<boolean> {
  const released = await database.notificationDelivery.updateMany({
    where: { id: claim.id, claimToken: claim.claimToken },
    data: {
      status: "RETRYING",
      nextAttemptAt: retryAt,
      claimToken: null,
      claimedAt: null,
      claimExpiresAt: null,
    },
  });
  return released.count === 1;
}
