import { Injectable } from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

@Injectable()
export class NotificationDeliveryHistoryService {
  constructor(private readonly database: DatabaseService) {}

  async list(workspaceId: string) {
    const items = await this.database.db.notificationDelivery.findMany({
      where: { workspaceId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
      select: {
        id: true,
        status: true,
        attemptCount: true,
        terminalReason: true,
        nextAttemptAt: true,
        createdAt: true,
        updatedAt: true,
        event: {
          select: {
            id: true,
            type: true,
            incidentId: true,
            occurredAt: true,
            payloadVersion: true,
          },
        },
        destination: {
          select: { id: true, name: true, type: true, version: true },
        },
        attempts: {
          orderBy: { attemptedAt: "asc" },
          select: {
            id: true,
            outcome: true,
            attemptedAt: true,
            durationMs: true,
            safeResponseCode: true,
            providerReference: true,
          },
        },
      },
    });
    return { items };
  }
}
