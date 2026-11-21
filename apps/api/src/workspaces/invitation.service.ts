import { createHash, randomBytes } from "node:crypto";
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { InvitationRole } from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const MEMBER_LIMIT = 10;
const INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000;
const RESEND_INTERVAL_MS = 60 * 1_000;

function inaccessible(): NotFoundException {
  return new NotFoundException({
    code: "RESOURCE_NOT_FOUND",
    message: "Resource not found.",
  });
}

function enforceResendInterval(lastSentAt: Date, now: Date): void {
  if (now.getTime() - lastSentAt.getTime() < RESEND_INTERVAL_MS) {
    throw new HttpException(
      {
        code: "INVITATION_RESEND_THROTTLED",
        message: "Invitation was sent recently. Try again later.",
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256")
    .update("pulsewatch:invitation-token:v1\0")
    .update(token)
    .digest("hex");
}

@Injectable()
export class InvitationService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    email: string,
    role: InvitationRole,
    requestId: string,
    now = new Date(),
  ) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_MS);

    const invitation = await this.database.db.$transaction(
      async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
        const existing = await transaction.invitation.findUnique({
          where: { workspaceId_email: { workspaceId, email } },
          select: {
            id: true,
            acceptedAt: true,
            expiresAt: true,
            lastSentAt: true,
          },
        });
        if (existing?.acceptedAt) {
          throw new ConflictException({
            code: "INVITATION_ALREADY_ACCEPTED",
            message: "Invitation has already been accepted.",
          });
        }
        if (existing) enforceResendInterval(existing.lastSentAt, now);

        const [members, reservedSeats] = await Promise.all([
          transaction.membership.count({ where: { workspaceId } }),
          transaction.invitation.count({
            where: { workspaceId, acceptedAt: null, expiresAt: { gt: now } },
          }),
        ]);
        const alreadyReserved = existing && existing.expiresAt > now;
        if (!alreadyReserved && members + reservedSeats >= MEMBER_LIMIT) {
          throw new ConflictException({
            code: "WORKSPACE_MEMBER_LIMIT_REACHED",
            message: "Workspace member limit reached.",
          });
        }

        const data = {
          role,
          tokenHash: hashInvitationToken(token),
          expiresAt,
          lastSentAt: now,
        };
        const created = existing
          ? await transaction.invitation.update({
              where: { id: existing.id },
              data,
              select: { id: true, expiresAt: true },
            })
          : await transaction.invitation.create({
              data: { workspaceId, email, ...data },
              select: { id: true, expiresAt: true },
            });
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: existing ? "invitation.resent" : "invitation.created",
          resourceType: "invitation",
          resourceId: created.id,
          changedFields: ["email", "role", "expiresAt"],
          requestId,
        });
        return created;
      },
    );
    return { ...invitation, token };
  }

  async resend(
    workspaceId: string,
    invitationId: string,
    actorId: string,
    requestId: string,
    now = new Date(),
  ) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_MS);
    return this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const existing = await transaction.invitation.findFirst({
        where: { id: invitationId, workspaceId, acceptedAt: null },
        select: { id: true, lastSentAt: true },
      });
      if (!existing) throw inaccessible();
      enforceResendInterval(existing.lastSentAt, now);
      const updated = await transaction.invitation.update({
        where: { id: invitationId },
        data: {
          tokenHash: hashInvitationToken(token),
          expiresAt,
          lastSentAt: now,
        },
        select: { id: true, expiresAt: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "invitation.resent",
        resourceType: "invitation",
        resourceId: invitationId,
        changedFields: ["tokenHash", "expiresAt", "lastSentAt"],
        requestId,
      });
      return { ...updated, token };
    });
  }

  async revoke(
    workspaceId: string,
    invitationId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    await this.database.db.$transaction(async (transaction) => {
      const removed = await transaction.invitation.deleteMany({
        where: { id: invitationId, workspaceId, acceptedAt: null },
      });
      if (removed.count !== 1) throw inaccessible();
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "invitation.revoked",
        resourceType: "invitation",
        resourceId: invitationId,
        requestId,
      });
    });
  }
}
