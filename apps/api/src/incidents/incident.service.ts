import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { publishWorkspaceUpdateHint, type Prisma } from "@pulsewatch/database";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { appendAuditEvent } from "../audit/audit-event.js";
import type {
  IncidentDetailQueryDto,
  IncidentListQueryDto,
} from "./incident.dto.js";
import { sanitizeIncidentText } from "./incident.dto.js";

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

  async acknowledge(
    workspaceId: string,
    incidentId: string,
    actorId: string,
    requestId: string,
    now = new Date(),
  ) {
    return this.database.db.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<
        Array<{
          id: string;
          acknowledgedAt: Date | null;
          acknowledgedById: string | null;
        }>
      >`
        SELECT
          id,
          acknowledged_at AS "acknowledgedAt",
          acknowledged_by_id AS "acknowledgedById"
        FROM incidents
        WHERE id = ${incidentId}::uuid
          AND workspace_id = ${workspaceId}::uuid
        FOR UPDATE
      `;
      const incident = rows[0];
      if (!incident) throw incidentNotFound();
      if (incident.acknowledgedAt) {
        return { ...incident, alreadyAcknowledged: true, event: null };
      }
      const event = await this.appendPrivateEvent(
        transaction,
        incidentId,
        actorId,
        "ACKNOWLEDGED",
        null,
        now,
      );
      await transaction.incident.update({
        where: { id: incidentId },
        data: { acknowledgedAt: now, acknowledgedById: actorId },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "incident.acknowledged",
        resourceType: "incident",
        resourceId: incidentId,
        changedFields: ["acknowledgedAt"],
        requestId,
      });
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "incidents",
        resourceId: incidentId,
      });
      return {
        id: incidentId,
        acknowledgedAt: now,
        acknowledgedById: actorId,
        alreadyAcknowledged: false,
        event,
      };
    });
  }

  async addPrivateUpdate(
    workspaceId: string,
    incidentId: string,
    actorId: string,
    text: string,
    requestId: string,
    now = new Date(),
  ) {
    const sanitized = validatedUpdateText(text);
    return this.database.db.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM incidents
        WHERE id = ${incidentId}::uuid
          AND workspace_id = ${workspaceId}::uuid
        FOR UPDATE
      `;
      if (!rows[0]) throw incidentNotFound();
      const event = await this.appendPrivateEvent(
        transaction,
        incidentId,
        actorId,
        "UPDATE",
        sanitized,
        now,
      );
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "incident.update_added",
        resourceType: "incident",
        resourceId: incidentId,
        changedFields: ["privateUpdate"],
        requestId,
      });
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "incidents",
        resourceId: incidentId,
      });
      return event;
    });
  }

  private async appendPrivateEvent(
    transaction: Parameters<
      Parameters<DatabaseService["db"]["$transaction"]>[0]
    >[0],
    incidentId: string,
    actorId: string,
    type: "ACKNOWLEDGED" | "UPDATE",
    text: string | null,
    createdAt: Date,
  ) {
    return this.appendEvent(
      transaction,
      incidentId,
      actorId,
      type,
      "PRIVATE",
      text,
      createdAt,
    );
  }

  /**
   * Shows exactly what a public incident update would contain if
   * published, without creating any event. The PRD requires an explicit
   * confirmation preview before private operator text is ever exposed.
   */
  async previewPublicUpdate(
    workspaceId: string,
    incidentId: string,
    text: string,
    now = new Date(),
  ) {
    const sanitized = validatedUpdateText(text);
    const incident = await this.database.db.incident.findFirst({
      where: { id: incidentId, workspaceId },
      select: { id: true },
    });
    if (!incident) throw incidentNotFound();
    return { type: "UPDATE" as const, text: sanitized, createdAt: now };
  }

  async publishUpdate(
    workspaceId: string,
    incidentId: string,
    actorId: string,
    text: string,
    requestId: string,
    now = new Date(),
  ) {
    const sanitized = validatedUpdateText(text);
    return this.database.db.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM incidents
        WHERE id = ${incidentId}::uuid
          AND workspace_id = ${workspaceId}::uuid
        FOR UPDATE
      `;
      if (!rows[0]) throw incidentNotFound();
      const event = await this.appendEvent(
        transaction,
        incidentId,
        actorId,
        "UPDATE",
        "PUBLIC",
        sanitized,
        now,
      );
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "incident.update_published",
        resourceType: "incident",
        resourceId: incidentId,
        changedFields: ["publicUpdate"],
        requestId,
      });
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "incidents",
        resourceId: incidentId,
      });
      return event;
    });
  }

  private async appendEvent(
    transaction: Parameters<
      Parameters<DatabaseService["db"]["$transaction"]>[0]
    >[0],
    incidentId: string,
    actorId: string,
    type: "ACKNOWLEDGED" | "UPDATE",
    visibility: "PRIVATE" | "PUBLIC",
    text: string | null,
    createdAt: Date,
  ) {
    const latest = await transaction.incidentEvent.findFirst({
      where: { incidentId },
      orderBy: { sequence: "desc" },
      select: { sequence: true },
    });
    return transaction.incidentEvent.create({
      data: {
        incidentId,
        actorId,
        type,
        visibility,
        text,
        sequence: (latest?.sequence ?? 0) + 1,
        createdAt,
      },
      select: {
        id: true,
        type: true,
        actorId: true,
        visibility: true,
        text: true,
        sequence: true,
        createdAt: true,
      },
    });
  }
}

function validatedUpdateText(text: string): string {
  const sanitized = sanitizeIncidentText(text);
  if (
    typeof sanitized !== "string" ||
    sanitized.length < 1 ||
    sanitized.length > 2000
  ) {
    throw new BadRequestException({
      code: "INVALID_INCIDENT_UPDATE",
      message:
        "Incident update text must contain between 1 and 2000 characters.",
    });
  }
  return sanitized;
}

function incidentNotFound() {
  return new NotFoundException({
    code: "RESOURCE_NOT_FOUND",
    message: "Resource not found.",
  });
}
