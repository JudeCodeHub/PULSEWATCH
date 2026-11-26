import { randomUUID } from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { WorkspaceRole } from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { normalizeOutboundHeaders } from "./header-policy.js";
import type { CreateMonitorDto } from "./monitor.dto.js";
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
}
