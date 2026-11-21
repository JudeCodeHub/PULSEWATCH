import { ForbiddenException, Injectable, SetMetadata } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
// Runtime import is required for Nest constructor injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { Reflector } from "@nestjs/core";
import { WorkspaceRole } from "@pulsewatch/database";
import type { WorkspaceRequest } from "./workspace.guard.js";

export const WorkspacePermission = {
  READ: "read",
  MANAGE_MONITORS: "manage_monitors",
  MANAGE_INCIDENTS: "manage_incidents",
  MANAGE_CONFIGURATION: "manage_configuration",
  MANAGE_MEMBERS: "manage_members",
  MANAGE_ADMINS: "manage_admins",
  MANAGE_OWNERSHIP: "manage_ownership",
} as const;

export type WorkspacePermission =
  (typeof WorkspacePermission)[keyof typeof WorkspacePermission];

const PERMISSION_KEY = "pulsewatch.workspace.permission";

const permissions: Record<WorkspacePermission, readonly WorkspaceRole[]> = {
  read: [
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.MEMBER,
    WorkspaceRole.VIEWER,
  ],
  manage_monitors: [
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.MEMBER,
  ],
  manage_incidents: [
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.MEMBER,
  ],
  manage_configuration: [WorkspaceRole.OWNER, WorkspaceRole.ADMIN],
  manage_members: [WorkspaceRole.OWNER, WorkspaceRole.ADMIN],
  manage_admins: [WorkspaceRole.OWNER],
  manage_ownership: [WorkspaceRole.OWNER],
};

export const RequireWorkspacePermission = (permission: WorkspacePermission) =>
  SetMetadata(PERMISSION_KEY, permission);

export function roleHasPermission(
  role: WorkspaceRole,
  permission: WorkspacePermission,
): boolean {
  return permissions[permission].includes(role);
}

@Injectable()
export class WorkspacePermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permission = this.reflector.getAllAndOverride<WorkspacePermission>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!permission) return true;
    const request = context.switchToHttp().getRequest<WorkspaceRequest>();
    if (
      !request.workspaceAccess ||
      !roleHasPermission(request.workspaceAccess.role, permission)
    ) {
      throw new ForbiddenException({
        code: "INSUFFICIENT_WORKSPACE_PERMISSION",
        message: "You do not have permission to perform this operation.",
      });
    }
    return true;
  }
}
