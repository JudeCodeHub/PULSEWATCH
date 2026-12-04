import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  publishWorkspaceUpdateHint,
  WorkspaceRole,
  type Prisma,
} from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { normalizeOutboundHeaders } from "./header-policy.js";
import { canonicalizeMonitorTarget } from "./monitor-validation.js";
import type {
  CreateMonitorDto,
  MonitorListQueryDto,
  UpdateMonitorDto,
} from "./monitor.dto.js";
import { encryptMonitorHeaders } from "./monitor-secret.js";

const MONITOR_LIMIT = 50;
const MONITOR_CREATE_ROUTE = "POST /workspaces/:workspaceId/monitors";
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const EXECUTION_FIELDS = new Set([
  "url",
  "method",
  "intervalSeconds",
  "timeoutMs",
  "assertions",
  "maxLatencyMs",
  "failureThreshold",
  "recoveryThreshold",
  "headers",
  "enabled",
]);

@Injectable()
export class MonitorService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    input: CreateMonitorDto,
    requestId: string,
    now = new Date(),
    idempotencyKey?: string,
  ) {
    const key = idempotencyKey?.trim();
    if (idempotencyKey !== undefined && (!key || key.length > 255)) {
      throw new BadRequestException({
        code: "INVALID_IDEMPOTENCY_KEY",
        message: "Idempotency-Key must contain between 1 and 255 characters.",
      });
    }
    const monitorId = randomUUID();
    const headers = normalizeOutboundHeaders(input.headers ?? {});
    const targetUrl = canonicalizeMonitorTarget(input.url);
    const requestHash = hashIdempotentRequest(input);

    return this.database.db.$transaction(async (transaction) => {
      if (key) {
        const lockScope = `${actorId}:${workspaceId}:${MONITOR_CREATE_ROUTE}:${key}`;
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockScope}, 0))`;
        const existing = await transaction.idempotencyRecord.findUnique({
          where: {
            actorId_workspaceId_route_key: {
              actorId,
              workspaceId,
              route: MONITOR_CREATE_ROUTE,
              key,
            },
          },
        });
        if (existing && existing.expiresAt > now) {
          if (existing.requestHash !== requestHash) {
            throw new ConflictException({
              code: "IDEMPOTENCY_KEY_REUSED",
              message:
                "Idempotency-Key was already used with a different request.",
            });
          }
          return existing.response;
        }
        if (existing) {
          await transaction.idempotencyRecord.delete({
            where: { id: existing.id },
          });
        }
      }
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
          url: targetUrl,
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
          version: true,
          enabled: true,
          createdAt: true,
        },
      });
      await transaction.monitorState.create({ data: { monitorId } });
      await transaction.monitorConfigurationInterval.create({
        data: {
          workspaceId,
          monitorId,
          generation: 1,
          intervalSeconds: input.intervalSeconds,
          paused: !input.enabled,
          effectiveFrom: now,
        },
      });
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
      const response = {
        ...monitor,
        hasCustomHeaders: Object.keys(headers).length > 0,
      };
      if (key) {
        await transaction.idempotencyRecord.create({
          data: {
            actorId,
            workspaceId,
            route: MONITOR_CREATE_ROUTE,
            key,
            requestHash,
            response: JSON.parse(
              JSON.stringify(response),
            ) as Prisma.InputJsonValue,
            expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
          },
        });
      }
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "monitors",
        resourceId: monitorId,
      });
      return response;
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

  async detail(workspaceId: string, monitorId: string, now = new Date()) {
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
        version: true,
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
    const activeMaintenance = await this.database.db.maintenanceWindow.findMany(
      {
        where: {
          workspaceId,
          cancelledAt: null,
          startsAt: { lte: now },
          endsAt: { gt: now },
          monitors: { some: { workspaceId, monitorId } },
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          title: true,
          description: true,
          startsAt: true,
          endsAt: true,
        },
      },
    );
    const latestObservation = await this.database.db.checkResult.findFirst({
      where: { workspaceId, monitorId },
      orderBy: [{ scheduledAt: "desc" }, { id: "desc" }],
      select: {
        scheduledAt: true,
        completedAt: true,
        outcome: true,
        failureCategory: true,
        statusCode: true,
        durationMs: true,
        region: true,
        safeErrorCode: true,
      },
    });
    const { secret, ...monitor } = row;
    return {
      ...monitor,
      hasCustomHeaders: Boolean(secret),
      headerKeyVersion: secret?.keyVersion ?? null,
      latestObservation,
      maintenance: { active: activeMaintenance },
    };
  }

  async update(
    workspaceId: string,
    monitorId: string,
    actorId: string,
    expectedVersion: number,
    input: UpdateMonitorDto,
    requestId: string,
    now = new Date(),
  ) {
    const changedFields = Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field);
    if (changedFields.length === 0) {
      throw new BadRequestException({
        code: "EMPTY_MONITOR_UPDATE",
        message: "At least one monitor field is required.",
      });
    }
    const executionChanged = changedFields.some((field) =>
      EXECUTION_FIELDS.has(field),
    );
    const replacementHeaders =
      input.headers && Object.keys(input.headers).length > 0
        ? normalizeOutboundHeaders(input.headers)
        : undefined;
    const targetUrl =
      input.url === undefined
        ? undefined
        : canonicalizeMonitorTarget(input.url);

    return this.database.db.$transaction(async (transaction) => {
      const current = await transaction.monitor.findFirst({
        where: { id: monitorId, workspaceId, deletedAt: null },
        select: {
          version: true,
          enabled: true,
          intervalSeconds: true,
          generation: true,
        },
      });
      if (!current) {
        throw new NotFoundException({
          code: "RESOURCE_NOT_FOUND",
          message: "Resource not found.",
        });
      }
      if (current.version !== expectedVersion) throw versionConflict();

      const effectiveEnabled = input.enabled ?? current.enabled;
      const updated = await transaction.monitor.updateMany({
        where: {
          id: monitorId,
          workspaceId,
          deletedAt: null,
          version: expectedVersion,
        },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(targetUrl !== undefined ? { url: targetUrl } : {}),
          ...(input.method !== undefined ? { method: input.method } : {}),
          ...(input.intervalSeconds !== undefined
            ? { intervalSeconds: input.intervalSeconds }
            : {}),
          ...(input.timeoutMs !== undefined
            ? { timeoutMs: input.timeoutMs }
            : {}),
          ...(input.assertions !== undefined
            ? {
                assertions: {
                  acceptedStatusRanges:
                    input.assertions.acceptedStatusRanges.map(
                      ({ from, to }) => ({
                        from,
                        to,
                      }),
                    ),
                },
              }
            : {}),
          ...(input.maxLatencyMs !== undefined
            ? { maxLatencyMs: input.maxLatencyMs }
            : {}),
          ...(input.failureThreshold !== undefined
            ? { failureThreshold: input.failureThreshold }
            : {}),
          ...(input.recoveryThreshold !== undefined
            ? { recoveryThreshold: input.recoveryThreshold }
            : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          version: { increment: 1 },
          ...(executionChanged
            ? {
                generation: { increment: 1 },
                nextDueAt: effectiveEnabled ? now : null,
              }
            : {}),
        },
      });
      if (updated.count !== 1) throw versionConflict();
      if (executionChanged) {
        await rollConfigurationInterval(transaction, {
          workspaceId,
          monitorId,
          generation: current.generation + 1,
          intervalSeconds: input.intervalSeconds ?? current.intervalSeconds,
          paused: !effectiveEnabled,
          effectiveAt: now,
        });
        await transaction.monitorState.update({
          where: { monitorId },
          data: {
            failureStreak: 0,
            recoveryStreak: 0,
            ...(input.enabled !== undefined
              ? { health: input.enabled ? "PENDING" : "PAUSED" }
              : {}),
          },
        });
      }
      if (input.headers !== undefined) {
        if (replacementHeaders) {
          const encrypted = encryptMonitorHeaders(
            replacementHeaders,
            `${workspaceId}:${monitorId}`,
          );
          await transaction.monitorSecret.upsert({
            where: { monitorId },
            create: {
              monitorId,
              encryptedHeaders: new Uint8Array(encrypted.ciphertext),
              keyVersion: encrypted.keyVersion,
            },
            update: {
              encryptedHeaders: new Uint8Array(encrypted.ciphertext),
              keyVersion: encrypted.keyVersion,
            },
          });
        } else {
          await transaction.monitorSecret.deleteMany({ where: { monitorId } });
        }
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "monitor.updated",
        resourceType: "monitor",
        resourceId: monitorId,
        changedFields,
        requestId,
      });
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "monitors",
        resourceId: monitorId,
      });
      return transaction.monitor.findUniqueOrThrow({
        where: { id: monitorId },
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
          version: true,
          generation: true,
          enabled: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    });
  }

  async setPaused(
    workspaceId: string,
    monitorId: string,
    actorId: string,
    expectedVersion: number,
    paused: boolean,
    requestId: string,
    now = new Date(),
  ) {
    return this.database.db.$transaction(async (transaction) => {
      const current = await transaction.monitor.findFirst({
        where: { id: monitorId, workspaceId, deletedAt: null },
        select: {
          id: true,
          version: true,
          generation: true,
          intervalSeconds: true,
        },
      });
      if (!current) {
        throw new NotFoundException({
          code: "RESOURCE_NOT_FOUND",
          message: "Resource not found.",
        });
      }
      if (current.version !== expectedVersion) throw versionConflict();
      const updated = await transaction.monitor.updateMany({
        where: {
          id: monitorId,
          workspaceId,
          deletedAt: null,
          version: expectedVersion,
        },
        data: {
          enabled: !paused,
          nextDueAt: paused ? null : now,
          version: { increment: 1 },
          generation: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        const exists = await transaction.monitor.findFirst({
          where: { id: monitorId, workspaceId, deletedAt: null },
          select: { id: true },
        });
        if (!exists) {
          throw new NotFoundException({
            code: "RESOURCE_NOT_FOUND",
            message: "Resource not found.",
          });
        }
        throw versionConflict();
      }
      await rollConfigurationInterval(transaction, {
        workspaceId,
        monitorId,
        generation: current.generation + 1,
        intervalSeconds: current.intervalSeconds,
        paused,
        effectiveAt: now,
      });
      await transaction.monitorState.update({
        where: { monitorId },
        data: {
          health: paused ? "PAUSED" : "PENDING",
          failureStreak: 0,
          recoveryStreak: 0,
        },
      });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: paused ? "monitor.paused" : "monitor.resumed",
        resourceType: "monitor",
        resourceId: monitorId,
        changedFields: ["enabled", "nextDueAt", "generation"],
        requestId,
      });
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "monitors",
        resourceId: monitorId,
      });
      return transaction.monitor.findUniqueOrThrow({
        where: { id: monitorId },
        select: {
          id: true,
          enabled: true,
          nextDueAt: true,
          version: true,
          generation: true,
          state: {
            select: {
              health: true,
              failureStreak: true,
              recoveryStreak: true,
              activeIncidentId: true,
            },
          },
        },
      });
    });
  }

  async tombstone(
    workspaceId: string,
    monitorId: string,
    actorId: string,
    expectedVersion: number,
    requestId: string,
    now = new Date(),
  ): Promise<void> {
    await this.database.db.$transaction(async (transaction) => {
      const deleted = await transaction.monitor.updateMany({
        where: {
          id: monitorId,
          workspaceId,
          deletedAt: null,
          version: expectedVersion,
        },
        data: {
          name: "Deleted monitor",
          url: "https://deleted.invalid",
          tags: [],
          enabled: false,
          nextDueAt: null,
          deletedAt: now,
          version: { increment: 1 },
          generation: { increment: 1 },
        },
      });
      if (deleted.count !== 1) {
        const exists = await transaction.monitor.findFirst({
          where: { id: monitorId, workspaceId, deletedAt: null },
          select: { id: true },
        });
        if (!exists) {
          throw new NotFoundException({
            code: "RESOURCE_NOT_FOUND",
            message: "Resource not found.",
          });
        }
        throw versionConflict();
      }

      await transaction.monitorConfigurationInterval.updateMany({
        where: { workspaceId, monitorId, effectiveTo: null },
        data: { effectiveTo: now },
      });

      await transaction.monitorSecret.deleteMany({ where: { monitorId } });
      await transaction.monitorState.update({
        where: { monitorId },
        data: { health: "PAUSED", failureStreak: 0, recoveryStreak: 0 },
      });

      const affectedComponents = await transaction.statusComponent.findMany({
        where: { workspaceId, monitorId },
        select: { pageId: true },
      });
      if (affectedComponents.length > 0) {
        await transaction.statusComponent.deleteMany({
          where: { workspaceId, monitorId },
        });
        await transaction.statusPage.updateMany({
          where: {
            workspaceId,
            id: { in: [...new Set(affectedComponents.map((c) => c.pageId))] },
          },
          data: { version: { increment: 1 } },
        });
      }

      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "monitor.deleted",
        resourceType: "monitor",
        resourceId: monitorId,
        changedFields: [
          "name",
          "url",
          "tags",
          "enabled",
          "nextDueAt",
          "deletedAt",
          "generation",
        ],
        requestId,
      });
      await publishWorkspaceUpdateHint(transaction, {
        workspaceId,
        resource: "monitors",
        resourceId: monitorId,
      });
    });
  }
}

async function rollConfigurationInterval(
  transaction: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    monitorId: string;
    generation: number;
    intervalSeconds: number;
    paused: boolean;
    effectiveAt: Date;
  },
) {
  const closed = await transaction.monitorConfigurationInterval.updateMany({
    where: {
      workspaceId: input.workspaceId,
      monitorId: input.monitorId,
      effectiveTo: null,
    },
    data: { effectiveTo: input.effectiveAt },
  });
  if (closed.count !== 1) {
    throw new Error("MONITOR_CONFIGURATION_INTERVAL_MISSING");
  }
  await transaction.monitorConfigurationInterval.create({
    data: {
      workspaceId: input.workspaceId,
      monitorId: input.monitorId,
      generation: input.generation,
      intervalSeconds: input.intervalSeconds,
      paused: input.paused,
      effectiveFrom: input.effectiveAt,
    },
  });
}

function versionConflict(): ConflictException {
  return new ConflictException({
    code: "MONITOR_VERSION_CONFLICT",
    message: "Monitor configuration changed. Refresh and try again.",
  });
}

function hashIdempotentRequest(input: CreateMonitorDto): string {
  return createHash("sha256").update(canonicalJson(input)).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
