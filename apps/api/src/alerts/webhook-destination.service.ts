import { randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import {
  decryptMonitorHeaders,
  encryptMonitorHeaders,
} from "../monitors/monitor-secret.js";
import {
  canonicalizeMonitorTarget,
  MonitorUrlPolicyError,
} from "../monitors/monitor-validation.js";

const invalidWebhookUrl = {
  code: "INVALID_WEBHOOK_URL",
  message:
    "Webhook URL must use HTTPS on port 443 and contain no credentials or fragment.",
} as const;

export function canonicalizeWebhookUrl(value: string): string {
  try {
    const canonical = canonicalizeMonitorTarget(value);
    const url = new URL(canonical);
    if (url.protocol !== "https:" || (url.port && url.port !== "443")) {
      throw new MonitorUrlPolicyError();
    }
    return canonical;
  } catch {
    throw new BadRequestException(invalidWebhookUrl);
  }
}

export function maskWebhookUrl(value: string): string {
  const url = new URL(value);
  for (const key of new Set(url.searchParams.keys())) {
    url.searchParams.set(key, "***");
  }
  return url.toString();
}

@Injectable()
export class WebhookDestinationService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    name: string,
    inputUrl: string,
    requestId: string,
  ) {
    const url = canonicalizeWebhookUrl(inputUrl);
    const destinationId = randomUUID();
    const signingSecret = randomBytes(32).toString("base64url");
    const encrypted = encryptMonitorHeaders(
      { url, signingSecret },
      `alert-destination:${workspaceId}:${destinationId}`,
    );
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
            type: "WEBHOOK",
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
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "alert_destination.webhook_created",
          resourceType: "alert_destination",
          resourceId: destinationId,
          changedFields: ["name", "url", "signingSecret", "type"],
          requestId,
        });
        return created;
      },
    );
    return {
      ...destination,
      urlMasked: maskWebhookUrl(url),
      hasSigningSecret: true,
      signingSecret,
      signingKeyVersion: destination.version,
    };
  }

  async rotateSigningSecret(
    workspaceId: string,
    destinationId: string,
    actorId: string,
    requestId: string,
    now = new Date(),
  ) {
    return this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`webhook-secret:${destinationId}`}, 0))`;
      const destination = await transaction.alertDestination.findFirst({
        where: {
          id: destinationId,
          workspaceId,
          type: "WEBHOOK",
          deletedAt: null,
        },
        select: {
          id: true,
          encryptedConfig: true,
          keyVersion: true,
          version: true,
        },
      });
      if (!destination) throw new NotFoundException("Destination not found.");
      const context = `alert-destination:${workspaceId}:${destinationId}`;
      const current = decryptMonitorHeaders(
        destination.encryptedConfig,
        destination.keyVersion,
        context,
      );
      const signingSecret = randomBytes(32).toString("base64url");
      const encrypted = encryptMonitorHeaders(
        { url: current.url ?? "", signingSecret },
        context,
      );
      const updated = await transaction.alertDestination.update({
        where: { id: destinationId },
        data: {
          encryptedConfig: new Uint8Array(encrypted.ciphertext),
          keyVersion: encrypted.keyVersion,
          version: { increment: 1 },
        },
        select: { version: true },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "alert_destination.signing_secret_rotated",
        resourceType: "alert_destination",
        resourceId: destinationId,
        changedFields: ["signingSecret", "version"],
        requestId,
      });
      return {
        destinationId,
        signingSecret,
        signingKeyVersion: updated.version,
        rotatedAt: now,
      };
    });
  }

  async get(workspaceId: string, destinationId: string) {
    const destination = await this.database.db.alertDestination.findFirst({
      where: {
        id: destinationId,
        workspaceId,
        type: "WEBHOOK",
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        type: true,
        enabled: true,
        verifiedAt: true,
        version: true,
        createdAt: true,
        updatedAt: true,
        encryptedConfig: true,
        keyVersion: true,
      },
    });
    if (!destination) throw new NotFoundException("Destination not found.");
    const config = decryptMonitorHeaders(
      destination.encryptedConfig,
      destination.keyVersion,
      `alert-destination:${workspaceId}:${destinationId}`,
    );
    return {
      id: destination.id,
      name: destination.name,
      type: destination.type,
      enabled: destination.enabled,
      verifiedAt: destination.verifiedAt,
      version: destination.version,
      createdAt: destination.createdAt,
      updatedAt: destination.updatedAt,
      urlMasked: maskWebhookUrl(config.url ?? ""),
      hasSigningSecret: Boolean(config.signingSecret),
    };
  }
}
