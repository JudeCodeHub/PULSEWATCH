import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import type { ReplaceAlertSubscriptionsDto } from "./alert-destination.dto.js";

const invalidSelection = {
  code: "INVALID_ALERT_SUBSCRIPTION",
  message:
    "Choose either all monitors or one or more monitor IDs, and select at least one incident event.",
} as const;

@Injectable()
export class AlertSubscriptionService {
  constructor(private readonly database: DatabaseService) {}

  async get(workspaceId: string, destinationId: string) {
    await this.requireDestination(workspaceId, destinationId);
    const subscriptions = await this.database.db.alertSubscription.findMany({
      where: { workspaceId, destinationId },
      orderBy: { createdAt: "asc" },
      select: {
        monitorId: true,
        allMonitors: true,
        incidentOpened: true,
        incidentResolved: true,
      },
    });
    return this.toResponse(subscriptions);
  }

  async replace(
    workspaceId: string,
    destinationId: string,
    actorId: string,
    input: ReplaceAlertSubscriptionsDto,
    requestId: string,
  ) {
    const monitorIds = [...new Set(input.monitorIds)];
    if (
      (!input.incidentOpened && !input.incidentResolved) ||
      (input.allMonitors && monitorIds.length > 0) ||
      (!input.allMonitors && monitorIds.length === 0)
    ) {
      throw new BadRequestException(invalidSelection);
    }

    const subscriptions = await this.database.db.$transaction(
      async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alert-subscriptions:${destinationId}`}, 0))`;
        const destination = await transaction.alertDestination.findFirst({
          where: { id: destinationId, workspaceId, deletedAt: null },
          select: { id: true },
        });
        if (!destination) throw new NotFoundException("Destination not found.");

        if (!input.allMonitors) {
          const monitorCount = await transaction.monitor.count({
            where: { workspaceId, id: { in: monitorIds }, deletedAt: null },
          });
          if (monitorCount !== monitorIds.length) {
            throw new BadRequestException({
              code: "INVALID_SUBSCRIPTION_MONITOR",
              message: "Every selected monitor must belong to this workspace.",
            });
          }
        }

        await transaction.alertSubscription.deleteMany({
          where: { workspaceId, destinationId },
        });
        await transaction.alertSubscription.createMany({
          data: input.allMonitors
            ? [
                {
                  workspaceId,
                  destinationId,
                  monitorId: null,
                  allMonitors: true,
                  incidentOpened: input.incidentOpened,
                  incidentResolved: input.incidentResolved,
                },
              ]
            : monitorIds.map((monitorId) => ({
                workspaceId,
                destinationId,
                monitorId,
                allMonitors: false,
                incidentOpened: input.incidentOpened,
                incidentResolved: input.incidentResolved,
              })),
        });
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "alert_destination.subscriptions_replaced",
          resourceType: "alert_destination",
          resourceId: destinationId,
          changedFields: [
            "allMonitors",
            "monitorIds",
            "incidentOpened",
            "incidentResolved",
          ],
          requestId,
        });
        return transaction.alertSubscription.findMany({
          where: { workspaceId, destinationId },
          orderBy: { createdAt: "asc" },
          select: {
            monitorId: true,
            allMonitors: true,
            incidentOpened: true,
            incidentResolved: true,
          },
        });
      },
    );
    return this.toResponse(subscriptions);
  }

  private async requireDestination(workspaceId: string, destinationId: string) {
    const destination = await this.database.db.alertDestination.findFirst({
      where: { id: destinationId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!destination) throw new NotFoundException("Destination not found.");
  }

  private toResponse(
    subscriptions: Array<{
      monitorId: string | null;
      allMonitors: boolean;
      incidentOpened: boolean;
      incidentResolved: boolean;
    }>,
  ) {
    const allMonitors = subscriptions.some((item) => item.allMonitors);
    return {
      allMonitors,
      includesFutureMonitors: allMonitors,
      monitorIds: subscriptions.flatMap((item) =>
        item.monitorId ? [item.monitorId] : [],
      ),
      incidentOpened: subscriptions.some((item) => item.incidentOpened),
      incidentResolved: subscriptions.some((item) => item.incidentResolved),
    };
  }
}
