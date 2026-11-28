import { Injectable, NotFoundException } from "@nestjs/common";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { decryptMonitorHeaders } from "../monitors/monitor-secret.js";
import type { UpdateAlertDestinationDto } from "./alert-destination.dto.js";
import { maskWebhookUrl } from "./webhook-destination.service.js";

const destinationSelect = {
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
} as const;

function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

type DestinationRecord = {
  id: string;
  name: string;
  type: "EMAIL" | "WEBHOOK";
  enabled: boolean;
  verifiedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  encryptedConfig: Uint8Array;
  keyVersion: number;
};

function safeDestination(workspaceId: string, destination: DestinationRecord) {
  const config = decryptMonitorHeaders(
    destination.encryptedConfig,
    destination.keyVersion,
    `alert-destination:${workspaceId}:${destination.id}`,
  );
  const common = {
    id: destination.id,
    name: destination.name,
    type: destination.type,
    enabled: destination.enabled,
    verifiedAt: destination.verifiedAt,
    version: destination.version,
    createdAt: destination.createdAt,
    updatedAt: destination.updatedAt,
  };
  return destination.type === "EMAIL"
    ? { ...common, emailMasked: maskEmail(config.email ?? "") }
    : {
        ...common,
        urlMasked: maskWebhookUrl(config.url ?? ""),
        hasSigningSecret: Boolean(config.signingSecret),
      };
}

@Injectable()
export class AlertDestinationManagementService {
  constructor(private readonly database: DatabaseService) {}

  async list(workspaceId: string) {
    const destinations = await this.database.db.alertDestination.findMany({
      where: { workspaceId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: destinationSelect,
    });
    return destinations.map((destination) =>
      safeDestination(workspaceId, destination),
    );
  }

  async get(workspaceId: string, destinationId: string) {
    const destination = await this.find(workspaceId, destinationId);
    return safeDestination(workspaceId, destination);
  }

  async update(
    workspaceId: string,
    destinationId: string,
    actorId: string,
    input: UpdateAlertDestinationDto,
    requestId: string,
  ) {
    const data = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      version: { increment: 1 },
    };
    const destination = await this.database.db.$transaction(
      async (transaction) => {
        const updated = await transaction.alertDestination.updateMany({
          where: { id: destinationId, workspaceId, deletedAt: null },
          data,
        });
        if (updated.count !== 1) {
          throw new NotFoundException("Destination not found.");
        }
        if (input.enabled === false) {
          await transaction.notificationDelivery.updateMany({
            where: {
              workspaceId,
              destinationId,
              status: { in: ["PENDING", "RETRYING"] },
            },
            data: {
              status: "SUPPRESSED",
              terminalReason: "DESTINATION_DISABLED",
            },
          });
        }
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "alert_destination.updated",
          resourceType: "alert_destination",
          resourceId: destinationId,
          changedFields: Object.keys(input),
          requestId,
        });
        return transaction.alertDestination.findFirstOrThrow({
          where: { id: destinationId, workspaceId, deletedAt: null },
          select: destinationSelect,
        });
      },
    );
    return safeDestination(workspaceId, destination);
  }

  async remove(
    workspaceId: string,
    destinationId: string,
    actorId: string,
    requestId: string,
    now = new Date(),
  ) {
    await this.database.db.$transaction(async (transaction) => {
      const deleted = await transaction.alertDestination.updateMany({
        where: { id: destinationId, workspaceId, deletedAt: null },
        data: {
          enabled: false,
          deletedAt: now,
          version: { increment: 1 },
        },
      });
      if (deleted.count !== 1) {
        throw new NotFoundException("Destination not found.");
      }
      await transaction.notificationDelivery.updateMany({
        where: {
          workspaceId,
          destinationId,
          status: { in: ["PENDING", "RETRYING"] },
        },
        data: {
          status: "SUPPRESSED",
          terminalReason: "DESTINATION_DELETED",
        },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "alert_destination.deleted",
        resourceType: "alert_destination",
        resourceId: destinationId,
        changedFields: ["enabled", "deletedAt"],
        requestId,
      });
    });
    return { deleted: true };
  }

  private async find(workspaceId: string, destinationId: string) {
    const destination = await this.database.db.alertDestination.findFirst({
      where: { id: destinationId, workspaceId, deletedAt: null },
      select: destinationSelect,
    });
    if (!destination) throw new NotFoundException("Destination not found.");
    return destination;
  }
}
