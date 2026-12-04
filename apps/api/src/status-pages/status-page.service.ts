import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUniqueConstraintError } from "@pulsewatch/database";
import { appendAuditEvent } from "../audit/audit-event.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import type {
  CreateStatusPageDto,
  ReplaceStatusComponentsDto,
  UpdateStatusPageDto,
} from "./status-page.dto.js";

const statusPageSelection = {
  id: true,
  workspaceId: true,
  slug: true,
  title: true,
  description: true,
  publishedAt: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  components: {
    orderBy: [{ position: "asc" as const }, { id: "asc" as const }],
    select: {
      id: true,
      monitorId: true,
      publicName: true,
      position: true,
    },
  },
};

@Injectable()
export class StatusPageService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    workspaceId: string,
    actorId: string,
    input: CreateStatusPageDto,
    requestId: string,
  ) {
    try {
      return await this.database.db.$transaction(async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
        const pageCount = await transaction.statusPage.count({
          where: { workspaceId },
        });
        if (pageCount >= 3) {
          throw new ConflictException({
            code: "STATUS_PAGE_QUOTA_EXCEEDED",
            message: "A workspace can have at most three status pages.",
          });
        }
        const page = await transaction.statusPage.create({
          data: { workspaceId, ...input },
          select: statusPageSelection,
        });
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "status_page.created",
          resourceType: "status_page",
          resourceId: page.id,
          changedFields: ["slug", "title", "description"],
          requestId,
        });
        return page;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) throw slugConflict();
      throw error;
    }
  }

  list(workspaceId: string) {
    return this.database.db.statusPage.findMany({
      where: { workspaceId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: statusPageSelection,
    });
  }

  async update(
    workspaceId: string,
    pageId: string,
    actorId: string,
    expectedVersion: number,
    input: UpdateStatusPageDto,
    requestId: string,
  ) {
    const changedFields = Object.keys(input);
    if (changedFields.length === 0) {
      throw new BadRequestException({
        code: "EMPTY_STATUS_PAGE_UPDATE",
        message: "At least one status page field is required.",
      });
    }
    try {
      return await this.database.db.$transaction(async (transaction) => {
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
        const exists = await transaction.statusPage.findFirst({
          where: { id: pageId, workspaceId },
          select: { id: true },
        });
        if (!exists) throw statusPageNotFound();
        const result = await transaction.statusPage.updateMany({
          where: { id: pageId, workspaceId, version: expectedVersion },
          data: { ...input, version: { increment: 1 } },
        });
        if (result.count !== 1) {
          throw new ConflictException({
            code: "STATUS_PAGE_VERSION_CONFLICT",
            message: "The status page changed; reload it before editing.",
          });
        }
        const page = await transaction.statusPage.findUniqueOrThrow({
          where: { id: pageId },
          select: statusPageSelection,
        });
        await appendAuditEvent(transaction, {
          workspaceId,
          actorId,
          action: "status_page.updated",
          resourceType: "status_page",
          resourceId: pageId,
          changedFields,
          requestId,
        });
        return page;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) throw slugConflict();
      throw error;
    }
  }

  async replaceComponents(
    workspaceId: string,
    pageId: string,
    actorId: string,
    expectedVersion: number,
    input: ReplaceStatusComponentsDto,
    requestId: string,
  ) {
    return this.database.db.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId}, 0))`;
      const page = await transaction.statusPage.findFirst({
        where: { id: pageId, workspaceId },
        select: { id: true },
      });
      if (!page) throw statusPageNotFound();

      const monitorIds = input.components.map(({ monitorId }) => monitorId);
      const monitorCount = await transaction.monitor.count({
        where: {
          workspaceId,
          id: { in: monitorIds },
          deletedAt: null,
        },
      });
      if (monitorCount !== monitorIds.length) {
        throw new BadRequestException({
          code: "INVALID_STATUS_COMPONENT_MONITOR",
          message:
            "Every component must reference an active workspace monitor.",
        });
      }

      const updated = await transaction.statusPage.updateMany({
        where: { id: pageId, workspaceId, version: expectedVersion },
        data: { version: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw new ConflictException({
          code: "STATUS_PAGE_VERSION_CONFLICT",
          message: "The status page changed; reload it before editing.",
        });
      }
      await transaction.statusComponent.deleteMany({
        where: { pageId, workspaceId },
      });
      if (input.components.length > 0) {
        await transaction.statusComponent.createMany({
          data: input.components.map((component, position) => ({
            workspaceId,
            pageId,
            monitorId: component.monitorId,
            publicName: component.publicName,
            position,
          })),
        });
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "status_page.components_updated",
        resourceType: "status_page",
        resourceId: pageId,
        changedFields: ["components"],
        requestId,
      });
      return transaction.statusPage.findUniqueOrThrow({
        where: { id: pageId },
        select: statusPageSelection,
      });
    });
  }
}

function slugConflict(): ConflictException {
  return new ConflictException({
    code: "STATUS_PAGE_SLUG_CONFLICT",
    message: "That public status page slug is already in use.",
  });
}

function statusPageNotFound(): NotFoundException {
  return new NotFoundException({
    code: "STATUS_PAGE_NOT_FOUND",
    message: "Status page not found.",
  });
}
