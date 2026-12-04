import { Injectable } from "@nestjs/common";
import type { Prisma } from "@pulsewatch/database";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import type { AuditLogListQueryDto } from "./audit-log.dto.js";

@Injectable()
export class AuditLogService {
  constructor(private readonly database: DatabaseService) {}

  async list(workspaceId: string, query: AuditLogListQueryDto) {
    const where: Prisma.AuditLogWhereInput = {
      workspaceId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
    };
    const rows = await this.database.db.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        action: true,
        resourceType: true,
        resourceId: true,
        changedFields: true,
        requestId: true,
        createdAt: true,
        actorId: true,
        actor: { select: { normalizedEmail: true } },
      },
    });
    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: items.map(({ actor, ...entry }) => ({
        ...entry,
        actorEmail: actor?.normalizedEmail ?? null,
      })),
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
    };
  }
}
