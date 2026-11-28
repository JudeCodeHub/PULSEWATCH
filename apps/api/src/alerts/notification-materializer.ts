import type { DatabaseClient, Prisma } from "@pulsewatch/database";

const EVENT_KINDS = [
  "incident.notification.opened",
  "incident.notification.resolved",
] as const;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1_000;

interface DestinationSnapshot {
  destinationId: string;
  destinationType: "EMAIL" | "WEBHOOK";
  destinationVersion: number;
}

interface NotificationIntent {
  incidentId: string;
  workspaceId: string;
  monitorId: string;
  transitionSequence: number;
  eventType: "OPENED" | "RESOLVED";
  occurredAt: string;
  destinationSnapshot: DestinationSnapshot[];
  payloadVersion: number;
}

interface LockedOutboxEvent {
  id: string;
  kind: string;
  payload: unknown;
}

function intentPayload(value: unknown): NotificationIntent {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_NOTIFICATION_INTENT");
  }
  const payload = value as Partial<NotificationIntent>;
  if (
    typeof payload.incidentId !== "string" ||
    typeof payload.workspaceId !== "string" ||
    typeof payload.monitorId !== "string" ||
    !Number.isInteger(payload.transitionSequence) ||
    !["OPENED", "RESOLVED"].includes(payload.eventType ?? "") ||
    typeof payload.occurredAt !== "string" ||
    !Array.isArray(payload.destinationSnapshot) ||
    payload.destinationSnapshot.some(
      (item) =>
        !item ||
        typeof item.destinationId !== "string" ||
        !["EMAIL", "WEBHOOK"].includes(item.destinationType) ||
        !Number.isInteger(item.destinationVersion),
    ) ||
    payload.payloadVersion !== 1
  ) {
    throw new Error("INVALID_NOTIFICATION_INTENT");
  }
  return payload as NotificationIntent;
}

function retryDelay(attemptCount: number) {
  return Math.min(2 ** Math.min(attemptCount, 10) * 1_000, MAX_RETRY_DELAY_MS);
}

export async function materializeNextNotificationIntent(
  database: DatabaseClient,
  now = new Date(),
): Promise<boolean> {
  const candidate = await database.outboxEvent.findFirst({
    where: {
      kind: { in: [...EVENT_KINDS] },
      dispatchedAt: null,
      retryAt: { lte: now },
    },
    orderBy: [{ retryAt: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!candidate) return false;

  try {
    await database.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<LockedOutboxEvent[]>`
        SELECT id, kind, payload
        FROM outbox_events
        WHERE id = ${candidate.id}::uuid
          AND dispatched_at IS NULL
          AND retry_at <= ${now}
        FOR UPDATE SKIP LOCKED
      `;
      const event = locked[0];
      if (!event) return;
      const payload = intentPayload(event.payload);
      const expectedKind =
        payload.eventType === "OPENED"
          ? "incident.notification.opened"
          : "incident.notification.resolved";
      if (event.kind !== expectedKind) {
        throw new Error("INVALID_NOTIFICATION_INTENT_KIND");
      }

      const notificationEvent = await transaction.notificationEvent.upsert({
        where: {
          incidentId_transitionSequence: {
            incidentId: payload.incidentId,
            transitionSequence: payload.transitionSequence,
          },
        },
        create: {
          workspaceId: payload.workspaceId,
          incidentId: payload.incidentId,
          transitionSequence: payload.transitionSequence,
          type:
            payload.eventType === "OPENED"
              ? "INCIDENT_OPENED"
              : "INCIDENT_RESOLVED",
          payload: event.payload as Prisma.InputJsonValue,
          payloadVersion: payload.payloadVersion,
          occurredAt: new Date(payload.occurredAt),
        },
        update: {},
        select: { id: true },
      });

      const destinationIds = payload.destinationSnapshot.map(
        (item) => item.destinationId,
      );
      const destinations = await transaction.alertDestination.findMany({
        where: {
          workspaceId: payload.workspaceId,
          id: { in: destinationIds },
        },
        select: { id: true, enabled: true, deletedAt: true },
      });
      const current = new Map(destinations.map((item) => [item.id, item]));
      await transaction.notificationDelivery.createMany({
        data: payload.destinationSnapshot.flatMap((snapshot) => {
          const destination = current.get(snapshot.destinationId);
          if (!destination) return [];
          const suppressed =
            !destination.enabled || Boolean(destination.deletedAt);
          const terminalReason = destination.deletedAt
            ? "DESTINATION_DELETED"
            : !destination.enabled
              ? "DESTINATION_DISABLED"
              : null;
          return [
            {
              workspaceId: payload.workspaceId,
              eventId: notificationEvent.id,
              destinationId: snapshot.destinationId,
              status: suppressed
                ? ("SUPPRESSED" as const)
                : ("PENDING" as const),
              nextAttemptAt: now,
              terminalReason,
            },
          ];
        }),
        skipDuplicates: true,
      });
      await transaction.outboxEvent.updateMany({
        where: { id: event.id, dispatchedAt: null },
        data: { dispatchedAt: now, lastErrorCode: null },
      });
    });
  } catch {
    const current = await database.outboxEvent.findUnique({
      where: { id: candidate.id },
      select: { attemptCount: true },
    });
    const attemptCount = (current?.attemptCount ?? 0) + 1;
    await database.outboxEvent.updateMany({
      where: { id: candidate.id, dispatchedAt: null },
      data: {
        attemptCount,
        lastErrorCode: "NOTIFICATION_MATERIALIZATION_FAILED",
        retryAt: new Date(now.getTime() + retryDelay(attemptCount)),
      },
    });
  }
  return true;
}
