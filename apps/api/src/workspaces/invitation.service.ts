import { createHash, randomBytes } from "node:crypto";
import { ConflictException, Injectable } from "@nestjs/common";
import type { InvitationRole } from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const MEMBER_LIMIT = 10;
const INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000;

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
        const [members, reservedSeats] = await Promise.all([
          transaction.membership.count({ where: { workspaceId } }),
          transaction.invitation.count({
            where: { workspaceId, acceptedAt: null, expiresAt: { gt: now } },
          }),
        ]);
        if (members + reservedSeats >= MEMBER_LIMIT) {
          throw new ConflictException({
            code: "WORKSPACE_MEMBER_LIMIT_REACHED",
            message: "Workspace member limit reached.",
          });
        }

        const created = await transaction.invitation.create({
          data: {
            workspaceId,
            email,
            role,
            tokenHash: hashInvitationToken(token),
            expiresAt,
          },
          select: { id: true, expiresAt: true },
        });
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "invitation.created",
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
}
