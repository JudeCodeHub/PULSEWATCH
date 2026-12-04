import type { DatabaseClient } from "@pulsewatch/database";

export const WORKSPACE_PURGE_OUTBOX_KIND = "workspace.purge-requested";
export const WORKSPACE_PURGE_POLL_INTERVAL_MS = 60 * 60 * 1_000;

function validateBatchSize(batchSize: number): void {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
    throw new RangeError("Purge batch size must be between 1 and 100.");
  }
}

/**
 * Incident has no cascade path from Workspace/Monitor (it is restricted so
 * an incident can outlive a tombstoned monitor), and two other relations
 * are RESTRICT rather than CASCADE: MonitorState.activeIncident and
 * NotificationDelivery.coalescedEvent. Clearing those two first, then
 * deleting every incident explicitly, removes every blocker so the final
 * `workspace` delete can cascade cleanly through everything else
 * (monitors, maintenance, status pages, alert destinations, audit logs,
 * rollups, memberships, invitations).
 */
async function purgeWorkspace(
  database: Pick<DatabaseClient, "$transaction">,
  workspaceId: string,
  now: Date,
): Promise<void> {
  await database.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      UPDATE monitor_state
      SET active_incident_id = NULL
      WHERE monitor_id IN (
        SELECT id FROM monitors WHERE workspace_id = ${workspaceId}
      )
    `;
    await transaction.$executeRaw`
      UPDATE notification_deliveries
      SET coalesced_event_id = NULL
      WHERE workspace_id = ${workspaceId}
    `;
    await transaction.$executeRaw`
      DELETE FROM incidents WHERE workspace_id = ${workspaceId}
    `;
    await transaction.$executeRaw`
      DELETE FROM idempotency_records WHERE workspace_id = ${workspaceId}
    `;
    await transaction.workspace.delete({ where: { id: workspaceId } });
    await transaction.outboxEvent.updateMany({
      where: {
        kind: WORKSPACE_PURGE_OUTBOX_KIND,
        aggregateId: workspaceId,
        dispatchedAt: null,
      },
      data: { dispatchedAt: now },
    });
  });
}

/**
 * Permanently removes every tombstoned workspace's active-store data.
 * Once a workspace row is gone, any late-arriving queued job that tries to
 * write a check result or notification for it fails on a missing foreign
 * key rather than silently recreating data (PRD FR-11).
 */
export async function purgeTombstonedWorkspaces(
  database: Pick<DatabaseClient, "$transaction">,
  batchSize = 20,
  now = new Date(),
): Promise<number> {
  validateBatchSize(batchSize);
  const candidates = await database.$transaction(
    (transaction) =>
      transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM workspaces
      WHERE deleting_at IS NOT NULL
      ORDER BY deleting_at ASC
      LIMIT ${batchSize}
    `,
  );
  for (const candidate of candidates) {
    await purgeWorkspace(database, candidate.id, now);
  }
  return candidates.length;
}
