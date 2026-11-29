import type { DatabaseClient } from "@pulsewatch/database";
import type { ClaimedDelivery } from "./delivery-claim.js";

export async function coalesceResolvedDelivery(
  database: DatabaseClient,
  claim: ClaimedDelivery,
): Promise<boolean> {
  if (claim.attemptCount !== 0) return false;
  return database.$transaction(async (transaction) => {
    const opening = await transaction.notificationDelivery.findFirst({
      where: { id: claim.id, claimToken: claim.claimToken, attemptCount: 0 },
      select: {
        destinationId: true,
        event: {
          select: { incidentId: true, type: true, transitionSequence: true },
        },
      },
    });
    if (!opening || opening.event.type !== "INCIDENT_OPENED") return false;

    const recovery = await transaction.notificationDelivery.findFirst({
      where: {
        workspaceId: claim.workspaceId,
        destinationId: opening.destinationId,
        status: { in: ["PENDING", "RETRYING"] },
        claimToken: null,
        event: {
          incidentId: opening.event.incidentId,
          type: "INCIDENT_RESOLVED",
          transitionSequence: { gt: opening.event.transitionSequence },
        },
      },
      orderBy: { event: { transitionSequence: "asc" } },
      select: { id: true, eventId: true },
    });
    if (!recovery) return false;

    const attached = await transaction.notificationDelivery.updateMany({
      where: { id: claim.id, claimToken: claim.claimToken, attemptCount: 0 },
      data: { coalescedEventId: recovery.eventId },
    });
    if (attached.count !== 1) throw new Error("DELIVERY_CLAIM_LOST");
    const suppressed = await transaction.notificationDelivery.updateMany({
      where: {
        id: recovery.id,
        status: { in: ["PENDING", "RETRYING"] },
        claimToken: null,
      },
      data: {
        status: "SUPPRESSED",
        terminalReason: "COALESCED_WITH_OPENING",
      },
    });
    if (suppressed.count !== 1) throw new Error("RECOVERY_COALESCE_RACE");
    return true;
  });
}
