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
import type {
  CreateMaintenanceWindowDto,
  MaintenanceListQueryDto,
  UpdateMaintenanceWindowDto,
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
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (
      (from && !Number.isFinite(from.getTime())) ||
      (to && !Number.isFinite(to.getTime())) ||
      (from && to && to <= from)
    ) {
      throw invalidInterval();
    }
    const rows = await this.database.db.maintenanceWindow.findMany({
      where: {
        workspaceId,
        ...(query.monitorId
          ? { monitors: { some: { monitorId: query.monitorId, workspaceId } } }
          : {}),
        ...(from ? { endsAt: { gt: from } } : {}),
        ...(to ? { startsAt: { lt: to } } : {}),
      },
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

  async update(
    workspaceId: string,
    maintenanceId: string,
    actorId: string,
    expectedVersion: number,
    input: UpdateMaintenanceWindowDto,
    requestId: string,
  ) {
    const changedFields = Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field);
    if (changedFields.length === 0) {
      throw new BadRequestException({
        code: "EMPTY_MAINTENANCE_UPDATE",
        message: "At least one maintenance field is required.",
      });
    }
    const title =
      input.title === undefined
        ? undefined
        : normalizeMaintenanceText(input.title);
    const description =
      input.description === undefined
        ? undefined
        : normalizeMaintenanceText(input.description);
    if (
      (title !== undefined &&
        (typeof title !== "string" ||
          title.length < 1 ||
          title.length > 100)) ||
      (description !== undefined &&
        (typeof description !== "string" || description.length > 2000))
    ) {
      throw new BadRequestException({
        code: "INVALID_MAINTENANCE_TEXT",
        message: "Maintenance title or description is invalid.",
      });
    }
    return this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const current = await transaction.maintenanceWindow.findFirst({
        where: { id: maintenanceId, workspaceId },
        select: { startsAt: true, endsAt: true, cancelledAt: true },
      });
      if (!current) throw maintenanceNotFound();
      if (current.cancelledAt) throw maintenanceConflict();
      const startsAt = input.startsAt
        ? new Date(input.startsAt)
        : current.startsAt;
      const endsAt = input.endsAt ? new Date(input.endsAt) : current.endsAt;
      if (
        !Number.isFinite(startsAt.getTime()) ||
        !Number.isFinite(endsAt.getTime()) ||
        endsAt <= startsAt
      ) {
        throw invalidInterval();
      }

      const monitorIds = input.monitorIds
        ? [...new Set(input.monitorIds)]
        : undefined;
      if (monitorIds) {
        if (monitorIds.length !== input.monitorIds?.length) {
          throw invalidMonitorSelection();
        }
        const count = await transaction.monitor.count({
          where: {
            workspaceId,
            id: { in: monitorIds },
            deletedAt: null,
          },
        });
        if (count !== monitorIds.length) throw invalidMonitorSelection();
      }
      const updated = await transaction.maintenanceWindow.updateMany({
        where: {
          id: maintenanceId,
          workspaceId,
          version: expectedVersion,
          cancelledAt: null,
        },
        data: {
          ...(title !== undefined ? { title } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(input.startsAt !== undefined ? { startsAt } : {}),
          ...(input.endsAt !== undefined ? { endsAt } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw maintenanceConflict();
      if (monitorIds) {
        await transaction.maintenanceMonitor.deleteMany({
          where: { maintenanceId },
        });
        await transaction.maintenanceMonitor.createMany({
          data: monitorIds.map((monitorId) => ({
            maintenanceId,
            workspaceId,
            monitorId,
          })),
        });
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "maintenance.updated",
        resourceType: "maintenance_window",
        resourceId: maintenanceId,
        changedFields,
        requestId,
      });
      const window = await transaction.maintenanceWindow.findUniqueOrThrow({
        where: { id: maintenanceId },
        select: maintenanceSelection,
      });
      return flattenMaintenance(window);
    });
  }

  async cancel(
    workspaceId: string,
    maintenanceId: string,
    actorId: string,
    expectedVersion: number,
    requestId: string,
    now = new Date(),
  ) {
    return this.database.db.$transaction(async (transaction) => {
      const updated = await transaction.maintenanceWindow.updateMany({
        where: {
          id: maintenanceId,
          workspaceId,
          version: expectedVersion,
          cancelledAt: null,
        },
        data: { cancelledAt: now, version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        const exists = await transaction.maintenanceWindow.findFirst({
          where: { id: maintenanceId, workspaceId },
          select: { id: true },
        });
        if (!exists) throw maintenanceNotFound();
        throw maintenanceConflict();
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "maintenance.cancelled",
        resourceType: "maintenance_window",
        resourceId: maintenanceId,
        changedFields: ["cancelledAt"],
        requestId,
      });
      const window = await transaction.maintenanceWindow.findUniqueOrThrow({
        where: { id: maintenanceId },
        select: maintenanceSelection,
      });
      return flattenMaintenance(window);
    });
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

function invalidInterval() {
  return new BadRequestException({
    code: "INVALID_MAINTENANCE_INTERVAL",
    message: "Maintenance end time must be after its start time.",
  });
}

function maintenanceNotFound() {
  return new NotFoundException({
    code: "RESOURCE_NOT_FOUND",
    message: "Resource not found.",
  });
}

function maintenanceConflict() {
  return new ConflictException({
    code: "MAINTENANCE_VERSION_CONFLICT",
    message: "Maintenance window changed. Refresh and try again.",
  });
}
