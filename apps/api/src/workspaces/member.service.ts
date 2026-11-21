import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { WorkspaceRole } from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const denied = () =>
  new ForbiddenException({
    code: "MEMBERSHIP_ROLE_CHANGE_FORBIDDEN",
    message: "You cannot change this membership role.",
  });

@Injectable()
export class MemberService {
  constructor(private readonly database: DatabaseService) {}

  list(workspaceId: string) {
    return this.database.db.membership.findMany({
      where: { workspaceId },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: {
        userId: true,
        role: true,
        createdAt: true,
        user: { select: { normalizedEmail: true } },
      },
    });
  }

  async updateRole(
    workspaceId: string,
    targetUserId: string,
    actorId: string,
    actorRole: WorkspaceRole,
    role: WorkspaceRole,
    requestId: string,
  ) {
    const target = await this.database.db.membership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "Resource not found.",
      });
    }
    if (
      role === WorkspaceRole.OWNER ||
      target.role === WorkspaceRole.OWNER ||
      (actorRole === WorkspaceRole.ADMIN &&
        (role === WorkspaceRole.ADMIN ||
          target.role === WorkspaceRole.ADMIN)) ||
      (actorRole !== WorkspaceRole.OWNER && actorRole !== WorkspaceRole.ADMIN)
    ) {
      throw denied();
    }

    return this.database.db.$transaction(async (transaction) => {
      const membership = await transaction.membership.update({
        where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
        data: { role },
        select: { userId: true, role: true, createdAt: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "membership.role_updated",
        resourceType: "membership",
        resourceId: targetUserId,
        changedFields: ["role"],
        requestId,
      });
      return membership;
    });
  }
}
