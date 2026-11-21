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
}
