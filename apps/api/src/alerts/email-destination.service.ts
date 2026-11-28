import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { appendAuditEvent } from "../audit/audit-event.js";
import { encryptAccountEmailToken } from "../auth/account-email-outbox.js";
import { normalizeEmail } from "../auth/email.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { encryptMonitorHeaders } from "../monitors/monitor-secret.js";

const TOKEN_TTL_MS = 24 * 60 * 60 * 1_000;
const TOKEN_DOMAIN = "pulsewatch:destination-verification:v1";
const invalidToken = {
  code: "INVALID_DESTINATION_VERIFICATION_TOKEN",
  message: "The destination verification link is invalid or has expired.",
} as const;

export function hashDestinationVerificationToken(token: string) {
  return createHash("sha256")
    .update(TOKEN_DOMAIN)
    .update("\0")
    .update(token)
    .digest("hex");
}

function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

@Injectable()
export class EmailDestinationService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    name: string,
    email: string,
    requestId: string,
    now = new Date(),
  ) {
    const destinationId = randomUUID();
    const normalizedEmail = normalizeEmail(email);
    const encrypted = encryptMonitorHeaders(
      { email: normalizedEmail },
      `alert-destination:${workspaceId}:${destinationId}`,
    );
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);

    const destination = await this.database.db.$transaction(
      async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
        const destinationCount = await transaction.alertDestination.count({
          where: { workspaceId, deletedAt: null },
        });
        if (destinationCount >= 5) {
          throw new ConflictException({
            code: "ALERT_DESTINATION_LIMIT_REACHED",
            message: "A workspace can have at most five alert destinations.",
          });
        }
        const created = await transaction.alertDestination.create({
          data: {
            id: destinationId,
            workspaceId,
            type: "EMAIL",
            name: name.trim(),
            encryptedConfig: new Uint8Array(encrypted.ciphertext),
            keyVersion: encrypted.keyVersion,
            verifiedAt: null,
          },
          select: {
            id: true,
            name: true,
            type: true,
            enabled: true,
            verifiedAt: true,
            version: true,
            createdAt: true,
          },
        });
        const verification =
          await transaction.destinationVerificationToken.create({
            data: {
              workspaceId,
              destinationId,
              tokenHash: hashDestinationVerificationToken(token),
              expiresAt,
            },
            select: { id: true },
          });
        await transaction.outboxEvent.create({
          data: {
            kind: "destination.verify-email",
            aggregateId: verification.id,
            payload: {
              to: normalizedEmail,
              ...encryptAccountEmailToken(
                token,
                process.env.ACCOUNT_EMAIL_KEY ?? "",
              ),
              expiresAt: expiresAt.toISOString(),
            },
          },
        });
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "alert_destination.email_created",
          resourceType: "alert_destination",
          resourceId: destinationId,
          changedFields: ["name", "email", "type"],
          requestId,
        });
        return created;
      },
    );
    return { ...destination, emailMasked: maskEmail(normalizedEmail) };
  }

  async verify(token: string, now = new Date()) {
    const tokenHash = hashDestinationVerificationToken(token);
    const verified = await this.database.db.$transaction(
      async (transaction) => {
        const candidate =
          await transaction.destinationVerificationToken.findUnique({
            where: { tokenHash },
            select: { id: true, destinationId: true },
          });
        if (!candidate) return false;
        const consumed =
          await transaction.destinationVerificationToken.updateMany({
            where: {
              id: candidate.id,
              usedAt: null,
              expiresAt: { gt: now },
            },
            data: { usedAt: now },
          });
        if (consumed.count !== 1) return false;
        const destination = await transaction.alertDestination.updateMany({
          where: {
            id: candidate.destinationId,
            type: "EMAIL",
            deletedAt: null,
          },
          data: { verifiedAt: now },
        });
        return destination.count === 1;
      },
    );
    if (!verified) throw new BadRequestException(invalidToken);
    return { verified: true };
  }
}
