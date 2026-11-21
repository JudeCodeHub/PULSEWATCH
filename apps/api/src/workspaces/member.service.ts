import { randomUUID } from "node:crypto";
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

const removalDenied = () =>
  new ForbiddenException({
    code: "MEMBERSHIP_REMOVAL_FORBIDDEN",
    message: "You cannot remove this workspace member.",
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

  async remove(
    workspaceId: string,
    targetUserId: string,
    actorId: string,
    actorRole: WorkspaceRole,
    requestId: string,
    now = new Date(),
  ): Promise<void> {
    await this.database.db.$transaction(async (transaction) => {
      const target = await transaction.membership.findUnique({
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
        target.role === WorkspaceRole.OWNER ||
        (actorRole === WorkspaceRole.ADMIN &&
          target.role === WorkspaceRole.ADMIN) ||
        (actorRole !== WorkspaceRole.OWNER && actorRole !== WorkspaceRole.ADMIN)
      ) {
        throw removalDenied();
      }

      await transaction.membership.delete({
        where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      });
      await transaction.outboxEvent.create({
        data: {
          kind: "workspace.membership-revoked",
          aggregateId: randomUUID(),
          payload: {
            workspaceId,
            userId: targetUserId,
            revokedAt: now.toISOString(),
          },
        },
        select: { id: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "membership.removed",
        resourceType: "membership",
        resourceId: targetUserId,
        requestId,
      });
    });
  }

  async transferOwnership(
    workspaceId: string,
    currentOwnerId: string,
    nextOwnerId: string,
    requestId: string,
  ): Promise<void> {
    if (currentOwnerId === nextOwnerId) throw denied();
    await this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const memberships = await transaction.membership.findMany({
        where: {
          workspaceId,
          userId: { in: [currentOwnerId, nextOwnerId] },
        },
        select: { userId: true, role: true },
      });
      const current = memberships.find(
        (membership) => membership.userId === currentOwnerId,
      );
      const next = memberships.find(
        (membership) => membership.userId === nextOwnerId,
      );
      if (current?.role !== WorkspaceRole.OWNER || !next) throw denied();

      await transaction.membership.update({
        where: {
          workspaceId_userId: { workspaceId, userId: currentOwnerId },
        },
        data: { role: WorkspaceRole.ADMIN },
      });
      await transaction.membership.update({
        where: { workspaceId_userId: { workspaceId, userId: nextOwnerId } },
        data: { role: WorkspaceRole.OWNER },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId: currentOwnerId,
        action: "workspace.ownership_transferred",
        resourceType: "workspace",
        resourceId: workspaceId,
        changedFields: ["ownerId"],
        requestId,
      });
    });
  }
}
