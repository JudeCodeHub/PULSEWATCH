import { randomUUID } from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { WorkspaceRole, type Prisma } from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { normalizeOutboundHeaders } from "./header-policy.js";
import type { CreateMonitorDto, MonitorListQueryDto } from "./monitor.dto.js";
import { encryptMonitorHeaders } from "./monitor-secret.js";

const MONITOR_LIMIT = 50;

@Injectable()
export class MonitorService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    input: CreateMonitorDto,
    requestId: string,
    now = new Date(),
  ) {
    const monitorId = randomUUID();
    const headers = normalizeOutboundHeaders(input.headers ?? {});

    return this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const [membership, monitorCount] = await Promise.all([
        transaction.membership.findFirst({
          where: {
            workspaceId,
            userId: actorId,
            role: {
              in: [
                WorkspaceRole.OWNER,
                WorkspaceRole.ADMIN,
                WorkspaceRole.MEMBER,
              ],
            },
            user: { verifiedAt: { not: null } },
          },
          select: { userId: true },
        }),
        transaction.monitor.count({
          where: { workspaceId, deletedAt: null },
        }),
      ]);
      if (!membership) {
        throw new ForbiddenException({
          code: "MONITOR_CREATION_FORBIDDEN",
          message: "You cannot create monitors in this workspace.",
        });
      }
      if (monitorCount >= MONITOR_LIMIT) {
        throw new ConflictException({
          code: "WORKSPACE_MONITOR_LIMIT_REACHED",
          message: "Workspace monitor limit reached.",
        });
      }

      const monitor = await transaction.monitor.create({
        data: {
          id: monitorId,
          workspaceId,
          name: input.name,
          url: input.url,
          method: input.method,
          intervalSeconds: input.intervalSeconds,
          timeoutMs: input.timeoutMs,
          assertions: {
            acceptedStatusRanges: input.assertions.acceptedStatusRanges.map(
              ({ from, to }) => ({ from, to }),
            ),
          },
          maxLatencyMs: input.maxLatencyMs ?? null,
          failureThreshold: input.failureThreshold,
          recoveryThreshold: input.recoveryThreshold,
          tags: input.tags,
          enabled: input.enabled,
          nextDueAt: input.enabled ? now : null,
        },
        select: {
          id: true,
          workspaceId: true,
          name: true,
          url: true,
          method: true,
          intervalSeconds: true,
          timeoutMs: true,
          maxLatencyMs: true,
          failureThreshold: true,
          recoveryThreshold: true,
          tags: true,
          enabled: true,
          createdAt: true,
        },
      });
      await transaction.monitorState.create({ data: { monitorId } });
      if (Object.keys(headers).length > 0) {
        const encrypted = encryptMonitorHeaders(
          headers,
          `${workspaceId}:${monitorId}`,
        );
        await transaction.monitorSecret.create({
          data: {
            monitorId,
            encryptedHeaders: new Uint8Array(encrypted.ciphertext),
            keyVersion: encrypted.keyVersion,
          },
        });
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "monitor.created",
        resourceType: "monitor",
        resourceId: monitorId,
        changedFields: [
          "name",
          "url",
          "method",
          "intervalSeconds",
          "timeoutMs",
          "assertions",
          "maxLatencyMs",
          "failureThreshold",
          "recoveryThreshold",
          "tags",
          "enabled",
          ...(Object.keys(headers).length ? ["headers"] : []),
        ],
        requestId,
      });
      return { ...monitor, hasCustomHeaders: Object.keys(headers).length > 0 };
    });
  }

  async list(workspaceId: string, query: MonitorListQueryDto) {
    const where: Prisma.MonitorWhereInput = {
      workspaceId,
      deletedAt: null,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: "insensitive" } },
              { tags: { has: query.search } },
            ],
          }
        : {}),
      ...(query.tags?.length ? { tags: { hasEvery: query.tags } } : {}),
      ...(query.health ? { state: { is: { health: query.health } } } : {}),
    };
    const direction = query.direction;
    const orderBy: Prisma.MonitorOrderByWithRelationInput[] =
      query.sort === "health"
        ? [{ state: { health: direction } }, { id: direction }]
        : [{ [query.sort]: direction }, { id: direction }];
    const rows = await this.database.db.monitor.findMany({
      where,
      orderBy,
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        name: true,
        url: true,
        method: true,
        intervalSeconds: true,
        tags: true,
        enabled: true,
        createdAt: true,
        updatedAt: true,
        state: { select: { health: true, lastResultAt: true } },
        secret: { select: { keyVersion: true } },
      },
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: page.map(({ secret, ...monitor }) => ({
        ...monitor,
        hasCustomHeaders: Boolean(secret),
        headerKeyVersion: secret?.keyVersion ?? null,
      })),
      nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async detail(workspaceId: string, monitorId: string) {
    const row = await this.database.db.monitor.findFirst({
      where: { id: monitorId, workspaceId, deletedAt: null },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        url: true,
        method: true,
        intervalSeconds: true,
        timeoutMs: true,
        assertions: true,
        maxLatencyMs: true,
        failureThreshold: true,
        recoveryThreshold: true,
        tags: true,
        generation: true,
        enabled: true,
        createdAt: true,
        updatedAt: true,
        state: true,
        secret: { select: { keyVersion: true } },
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "Resource not found.",
      });
    }
    const { secret, ...monitor } = row;
    return {
      ...monitor,
      hasCustomHeaders: Boolean(secret),
      headerKeyVersion: secret?.keyVersion ?? null,
    };
  }
}
