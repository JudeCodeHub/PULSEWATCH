import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@pulsewatch/database";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import type {
  IncidentDetailQueryDto,
  IncidentListQueryDto,
} from "./incident.dto.js";

@Injectable()
export class IncidentService {
  constructor(private readonly database: DatabaseService) {}

  async list(workspaceId: string, query: IncidentListQueryDto) {
    const where: Prisma.IncidentWhereInput = {
      workspaceId,
      ...(query.status === "active"
        ? { resolvedAt: null }
        : query.status === "resolved"
          ? { resolvedAt: { not: null } }
          : {}),
    };
    const rows = await this.database.db.incident.findMany({
      where,
      orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        monitorId: true,
        observedStartAt: true,
        detectedAt: true,
        acknowledgedAt: true,
        recoveryStartedAt: true,
        resolvedAt: true,
        monitor: { select: { name: true } },
      },
    });
    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: items.map(({ monitor, ...incident }) => ({
        ...incident,
        monitorName: monitor.name,
      })),
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async detail(
    workspaceId: string,
    incidentId: string,
    query: IncidentDetailQueryDto,
  ) {
    const incident = await this.database.db.incident.findFirst({
      where: { id: incidentId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        monitorId: true,
        observedStartAt: true,
        detectedAt: true,
        acknowledgedAt: true,
        acknowledgedById: true,
        recoveryStartedAt: true,
        resolvedAt: true,
        createdAt: true,
        updatedAt: true,
        monitor: { select: { name: true } },
        events: {
          orderBy: { sequence: "asc" },
          select: {
            id: true,
            type: true,
            actorId: true,
            visibility: true,
            text: true,
            sequence: true,
            createdAt: true,
          },
        },
      },
    });
    if (!incident) {
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "Resource not found.",
      });
    }
    const checks = await this.database.db.checkResult.findMany({
      where: {
        workspaceId,
        monitorId: incident.monitorId,
        completedAt: {
          gte: incident.observedStartAt,
          ...(incident.resolvedAt ? { lte: incident.resolvedAt } : {}),
        },
      },
      orderBy: [{ completedAt: "desc" }, { id: "desc" }],
      take: query.checksLimit + 1,
      ...(query.checksCursor
        ? { cursor: { id: query.checksCursor }, skip: 1 }
        : {}),
      select: {
        id: true,
        runId: true,
        scheduledAt: true,
        startedAt: true,
        completedAt: true,
        outcome: true,
        failureCategory: true,
        statusCode: true,
        durationMs: true,
        region: true,
        safeErrorCode: true,
      },
    });
    const hasMore = checks.length > query.checksLimit;
    const checkItems = hasMore ? checks.slice(0, query.checksLimit) : checks;
    const { monitor, ...safeIncident } = incident;
    return {
      ...safeIncident,
      monitorName: monitor.name,
      checks: {
        items: checkItems,
        nextCursor: hasMore ? (checkItems.at(-1)?.id ?? null) : null,
      },
    };
  }
}
