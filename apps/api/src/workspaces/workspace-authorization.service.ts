import { Injectable, NotFoundException } from "@nestjs/common";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function inaccessible(): NotFoundException {
  return new NotFoundException({
    code: "RESOURCE_NOT_FOUND",
    message: "Resource not found.",
  });
}

@Injectable()
export class WorkspaceAuthorizationService {
  constructor(private readonly database: DatabaseService) {}

  async requireMembership(userId: string, workspaceId: string) {
    if (!UUID_PATTERN.test(workspaceId)) throw inaccessible();
    const membership = await this.database.db.membership.findFirst({
      where: {
        userId,
        workspaceId,
        workspace: { deletingAt: null },
      },
      select: {
        role: true,
        workspace: {
          select: { id: true, name: true, timezone: true, createdAt: true },
        },
      },
    });
    if (!membership) throw inaccessible();
    return membership;
  }

  async requireMonitor(userId: string, workspaceId: string, monitorId: string) {
    await this.requireMembership(userId, workspaceId);
    if (!UUID_PATTERN.test(monitorId)) throw inaccessible();
    const monitor = await this.database.db.monitor.findFirst({
      where: { id: monitorId, workspaceId, deletedAt: null },
    });
    if (!monitor) throw inaccessible();
    return monitor;
  }
}
