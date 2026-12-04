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
import {
  buildPublicIncidentDto,
  buildPublicStatusPageDto,
  type PublicIncidentDto,
  type PublicStatusComponentSource,
  type PublicStatusPageDto,
} from "./public-status.dto.js";
import type {
  CreateStatusPageDto,
  ReplaceStatusComponentsDto,
  UpdateStatusPageDto,
} from "./status-page.dto.js";
import {
  deriveComponentState,
  deriveOverallState,
  type MonitorHealth,
} from "./status-derivation.js";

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

  async remove(
    workspaceId: string,
    pageId: string,
    actorId: string,
    requestId: string,
  ): Promise<void> {
    await this.database.db.$transaction(async (transaction) => {
      const page = await transaction.statusPage.findFirst({
        where: { id: pageId, workspaceId },
        select: { id: true },
      });
      if (!page) throw statusPageNotFound();
      await transaction.statusPage.delete({ where: { id: pageId } });
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "status_page.deleted",
        resourceType: "status_page",
        resourceId: pageId,
        changedFields: [],
        requestId,
      });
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

  /**
   * Shows exactly the public fields the live page would render, computed
   * from current monitor/incident/maintenance state, without requiring the
   * page to be published first. Covers both the component summary and any
   * already-published incident history, since both are part of what a
   * visitor would see once the page is live.
   */
  async preview(
    workspaceId: string,
    pageId: string,
  ): Promise<{ page: PublicStatusPageDto; incidents: PublicIncidentDto[] }> {
    const page = await this.database.db.statusPage.findFirst({
      where: { id: pageId, workspaceId },
      select: statusPageSelection,
    });
    if (!page) throw statusPageNotFound();

    const now = new Date();
    const components = await this.buildComponentSources(
      workspaceId,
      page.components,
      now,
    );
    const overallState = deriveOverallState(
      components.map((component) => component.state),
    );
    const incidents = await this.buildPublicIncidents(
      workspaceId,
      page.components,
    );
    const region = await this.getMonitoringRegion(page.components);
    return {
      page: buildPublicStatusPageDto({
        slug: page.slug,
        title: page.title,
        description: page.description,
        publishedAt: page.publishedAt ?? now,
        state: overallState,
        dataFreshness: now,
        region,
        components,
      }),
      incidents,
    };
  }

  async publish(
    workspaceId: string,
    pageId: string,
    actorId: string,
    expectedVersion: number,
    requestId: string,
  ) {
    return this.database.db.$transaction(async (transaction) => {
      const page = await transaction.statusPage.findFirst({
        where: { id: pageId, workspaceId },
        select: { id: true, publishedAt: true },
      });
      if (!page) throw statusPageNotFound();
      const result = await transaction.statusPage.updateMany({
        where: { id: pageId, workspaceId, version: expectedVersion },
        data: {
          publishedAt: page.publishedAt ?? new Date(),
          version: { increment: 1 },
        },
      });
      if (result.count !== 1) {
        throw new ConflictException({
          code: "STATUS_PAGE_VERSION_CONFLICT",
          message: "The status page changed; reload it before editing.",
        });
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "status_page.published",
        resourceType: "status_page",
        resourceId: pageId,
        changedFields: ["publishedAt"],
        requestId,
      });
      return transaction.statusPage.findUniqueOrThrow({
        where: { id: pageId },
        select: statusPageSelection,
      });
    });
  }

  async unpublish(
    workspaceId: string,
    pageId: string,
    actorId: string,
    expectedVersion: number,
    requestId: string,
  ) {
    return this.database.db.$transaction(async (transaction) => {
      const page = await transaction.statusPage.findFirst({
        where: { id: pageId, workspaceId },
        select: { id: true },
      });
      if (!page) throw statusPageNotFound();
      const result = await transaction.statusPage.updateMany({
        where: { id: pageId, workspaceId, version: expectedVersion },
        data: { publishedAt: null, version: { increment: 1 } },
      });
      if (result.count !== 1) {
        throw new ConflictException({
          code: "STATUS_PAGE_VERSION_CONFLICT",
          message: "The status page changed; reload it before editing.",
        });
      }
      await appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: "status_page.unpublished",
        resourceType: "status_page",
        resourceId: pageId,
        changedFields: ["publishedAt"],
        requestId,
      });
      return transaction.statusPage.findUniqueOrThrow({
        where: { id: pageId },
        select: statusPageSelection,
      });
    });
  }

  /**
   * Unauthenticated visitor read. Only a page with a non-null publishedAt
   * is reachable here, and only the allowlisted public DTO fields leave
   * this method.
   */
  async getPublished(slug: string): Promise<PublicStatusPageDto> {
    const page = await this.database.db.statusPage.findFirst({
      where: { slug, publishedAt: { not: null } },
      select: statusPageSelection,
    });
    if (!page || !page.publishedAt) throw statusPageNotFound();

    const now = new Date();
    const components = await this.buildComponentSources(
      page.workspaceId,
      page.components,
      now,
    );
    const overallState = deriveOverallState(
      components.map((component) => component.state),
    );
    const region = await this.getMonitoringRegion(page.components);
    return buildPublicStatusPageDto({
      slug: page.slug,
      title: page.title,
      description: page.description,
      publishedAt: page.publishedAt,
      state: overallState,
      dataFreshness: now,
      region,
      components,
    });
  }

  /**
   * Unauthenticated visitor read of published incident history. Only
   * incidents carrying at least one explicitly published (PUBLIC) event
   * are returned, and only that event's sanitized text/timestamp leaves
   * this method; monitor identity and private notes never enter the query
   * result selection.
   */
  async getPublicIncidents(slug: string): Promise<PublicIncidentDto[]> {
    const page = await this.database.db.statusPage.findFirst({
      where: { slug, publishedAt: { not: null } },
      select: {
        workspaceId: true,
        components: { select: { monitorId: true, publicName: true } },
      },
    });
    if (!page) throw statusPageNotFound();
    return this.buildPublicIncidents(page.workspaceId, page.components);
  }

  private async buildPublicIncidents(
    workspaceId: string,
    components: readonly { monitorId: string; publicName: string }[],
  ): Promise<PublicIncidentDto[]> {
    if (components.length === 0) return [];
    const nameByMonitor = new Map(
      components.map((component) => [
        component.monitorId,
        component.publicName,
      ]),
    );
    const incidents = await this.database.db.incident.findMany({
      where: {
        workspaceId,
        monitorId: { in: [...nameByMonitor.keys()] },
        events: { some: { visibility: "PUBLIC" } },
      },
      orderBy: [{ observedStartAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        id: true,
        monitorId: true,
        observedStartAt: true,
        resolvedAt: true,
        events: {
          where: { visibility: "PUBLIC" },
          orderBy: { sequence: "asc" },
          select: { type: true, text: true, createdAt: true },
        },
      },
    });

    return incidents.map((incident) =>
      buildPublicIncidentDto({
        id: incident.id,
        componentName: nameByMonitor.get(incident.monitorId) ?? "Service",
        startedAt: incident.observedStartAt,
        resolvedAt: incident.resolvedAt,
        updates: incident.events,
      }),
    );
  }

  /**
   * Release 1 is single-region monitoring; rather than claim a region per
   * component, disclose the probe region behind the page's most recent
   * observation so visitors know what "monitored from" means here.
   */
  private async getMonitoringRegion(
    components: readonly { monitorId: string }[],
  ): Promise<string | null> {
    if (components.length === 0) return null;
    const latest = await this.database.db.checkResult.findFirst({
      where: { monitorId: { in: components.map((c) => c.monitorId) } },
      orderBy: { completedAt: "desc" },
      select: { region: true },
    });
    return latest?.region ?? null;
  }

  private async buildComponentSources(
    workspaceId: string,
    components: readonly {
      monitorId: string;
      publicName: string;
      position: number;
    }[],
    now: Date,
  ): Promise<PublicStatusComponentSource[]> {
    if (components.length === 0) return [];
    const monitorIds = components.map((component) => component.monitorId);

    const states = await this.database.db.monitorState.findMany({
      where: { monitorId: { in: monitorIds } },
      select: {
        monitorId: true,
        health: true,
        lastResultAt: true,
        activeIncidentId: true,
      },
    });
    const stateByMonitor = new Map(
      states.map((state) => [state.monitorId, state]),
    );

    const activeMaintenance =
      await this.database.db.maintenanceMonitor.findMany({
        where: {
          workspaceId,
          monitorId: { in: monitorIds },
          maintenance: {
            cancelledAt: null,
            startsAt: { lte: now },
            endsAt: { gt: now },
          },
        },
        select: { monitorId: true },
      });
    const monitorsInMaintenance = new Set(
      activeMaintenance.map((entry) => entry.monitorId),
    );

    return components.map((component) => {
      const state = stateByMonitor.get(component.monitorId);
      const derived = deriveComponentState({
        health: (state?.health ?? "PENDING") as MonitorHealth,
        hasActiveIncident: state?.activeIncidentId != null,
        hasActiveMaintenance: monitorsInMaintenance.has(component.monitorId),
      });
      return {
        publicName: component.publicName,
        position: component.position,
        state: derived.state,
        notice: derived.notice,
        observedAt: state?.lastResultAt ?? null,
      };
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
