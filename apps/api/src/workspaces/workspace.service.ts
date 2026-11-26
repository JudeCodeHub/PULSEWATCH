import { BadRequestException, Injectable } from "@nestjs/common";
import { WorkspaceRole } from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { appendAuditEvent } from "../audit/audit-event.js";

function validTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class WorkspaceService {
  constructor(private readonly database: DatabaseService) {}

  list(userId: string) {
    return this.database.db.membership.findMany({
      where: { userId, workspace: { deletingAt: null } },
      orderBy: { workspace: { name: "asc" } },
      select: {
        role: true,
        workspace: {
          select: {
            id: true,
            name: true,
            timezone: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async create(
    userId: string,
    name: string,
    timezone: string,
    requestId: string,
  ) {
    if (!validTimezone(timezone)) {
      throw new BadRequestException({
        code: "INVALID_TIMEZONE",
        message: "Timezone must be a valid IANA timezone.",
      });
    }

    return this.database.db.$transaction(async (transaction) => {
      const workspace = await transaction.workspace.create({
        data: { name, timezone },
        select: { id: true, name: true, timezone: true, createdAt: true },
      });
      await transaction.membership.create({
        data: { workspaceId: workspace.id, userId, role: WorkspaceRole.OWNER },
        select: { workspaceId: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId: workspace.id,
        actorId: userId,
        action: "workspace.created",
        resourceType: "workspace",
        resourceId: workspace.id,
        changedFields: ["name", "timezone"],
        requestId,
      });
      return workspace;
    });
  }

  async updateSettings(
    workspaceId: string,
    actorId: string,
    timezone: string,
    requestId: string,
  ) {
    if (!validTimezone(timezone)) {
      throw new BadRequestException({
        code: "INVALID_TIMEZONE",
        message: "Timezone must be a valid IANA timezone.",
      });
    }

    return this.database.db.$transaction(async (transaction) => {
      const workspace = await transaction.workspace.update({
        where: { id: workspaceId },
        data: { timezone },
        select: { id: true, name: true, timezone: true, createdAt: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "workspace.settings_updated",
        resourceType: "workspace",
        resourceId: workspaceId,
        changedFields: ["timezone"],
        requestId,
      });
      return workspace;
    });
  }

  async tombstone(
    workspaceId: string,
    ownerId: string,
    confirmationName: string,
    requestId: string,
    now = new Date(),
  ): Promise<void> {
    await this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const workspace = await transaction.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          name: true,
          deletingAt: true,
          memberships: {
            where: { userId: ownerId, role: WorkspaceRole.OWNER },
            select: { userId: true },
          },
        },
      });
      if (
        !workspace ||
        workspace.deletingAt ||
        workspace.memberships.length !== 1
      ) {
        throw new BadRequestException({
          code: "WORKSPACE_DELETION_NOT_ALLOWED",
          message: "Workspace cannot be deleted.",
        });
      }
      if (workspace.name !== confirmationName) {
        throw new BadRequestException({
          code: "WORKSPACE_NAME_CONFIRMATION_MISMATCH",
          message: "Workspace name confirmation does not match.",
        });
      }

      await transaction.workspace.update({
        where: { id: workspaceId },
        data: { deletingAt: now },
      });
      await transaction.outboxEvent.create({
        data: {
          kind: "workspace.purge-requested",
          aggregateId: workspaceId,
          payload: {
            workspaceId,
            purgeBy: new Date(
              now.getTime() + 24 * 60 * 60 * 1_000,
            ).toISOString(),
          },
        },
        select: { id: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId: ownerId,
        action: "workspace.deletion_requested",
        resourceType: "workspace",
        resourceId: workspaceId,
        changedFields: ["deletingAt"],
        requestId,
      });
    });
  }
}
