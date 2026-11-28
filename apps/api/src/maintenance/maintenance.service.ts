import { BadRequestException, Injectable } from "@nestjs/common";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import type {
  CreateMaintenanceWindowDto,
  MaintenanceListQueryDto,
} from "./maintenance.dto.js";
import { normalizeMaintenanceText } from "./maintenance.dto.js";

const maintenanceSelection = {
  id: true,
  workspaceId: true,
  title: true,
  description: true,
  startsAt: true,
  endsAt: true,
  cancelledAt: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  monitors: {
    orderBy: { monitorId: "asc" as const },
    select: { monitor: { select: { id: true, name: true } } },
  },
};

@Injectable()
export class MaintenanceService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    input: CreateMaintenanceWindowDto,
    requestId: string,
  ) {
    const title = normalizeMaintenanceText(input.title);
    const description = normalizeMaintenanceText(input.description);
    if (
      typeof title !== "string" ||
      title.length < 1 ||
      title.length > 100 ||
      typeof description !== "string" ||
      description.length > 2000
    ) {
      throw new BadRequestException({
        code: "INVALID_MAINTENANCE_TEXT",
        message: "Maintenance title or description is invalid.",
      });
    }
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (
      !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(endsAt.getTime()) ||
      endsAt <= startsAt
    ) {
      throw new BadRequestException({
        code: "INVALID_MAINTENANCE_INTERVAL",
        message: "Maintenance end time must be after its start time.",
      });
    }
    const monitorIds = [...new Set(input.monitorIds)];
    if (
      monitorIds.length === 0 ||
      monitorIds.length !== input.monitorIds.length
    ) {
      throw invalidMonitorSelection();
    }
    return this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const monitorCount = await transaction.monitor.count({
        where: {
          workspaceId,
          id: { in: monitorIds },
          deletedAt: null,
        },
      });
      if (monitorCount !== monitorIds.length) throw invalidMonitorSelection();

      const window = await transaction.maintenanceWindow.create({
        data: {
          workspaceId,
          title,
          description,
          startsAt,
          endsAt,
          monitors: {
            create: monitorIds.map((monitorId) => ({ workspaceId, monitorId })),
          },
        },
        select: maintenanceSelection,
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "maintenance.created",
        resourceType: "maintenance_window",
        resourceId: window.id,
        changedFields: [
          "title",
          "description",
          "startsAt",
          "endsAt",
          "monitorIds",
        ],
        requestId,
      });
      return flattenMaintenance(window);
    });
  }

  async list(workspaceId: string, query: MaintenanceListQueryDto) {
    const rows = await this.database.db.maintenanceWindow.findMany({
      where: { workspaceId },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: maintenanceSelection,
    });
    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: items.map(flattenMaintenance),
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
    };
  }
}

function flattenMaintenance<
  T extends { monitors: Array<{ monitor: unknown }> },
>(window: T) {
  const { monitors, ...rest } = window;
  return { ...rest, monitors: monitors.map(({ monitor }) => monitor) };
}

function invalidMonitorSelection() {
  return new BadRequestException({
    code: "INVALID_MAINTENANCE_MONITORS",
    message: "Every selected monitor must belong to this workspace.",
  });
}
