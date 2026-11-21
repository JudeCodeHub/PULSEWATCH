import { Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import type { WorkspaceRole } from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkspaceAuthorizationService } from "./workspace-authorization.service.js";
import type { SessionRequest } from "../auth/session.service.js";

export interface WorkspaceRequest extends SessionRequest {
  params: { workspaceId?: string };
  workspaceAccess?: {
    role: WorkspaceRole;
    workspace: {
      id: string;
      name: string;
      timezone: string;
      createdAt: Date;
    };
  };
}

@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(private readonly authorization: WorkspaceAuthorizationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<WorkspaceRequest>();
    request.workspaceAccess = await this.authorization.requireMembership(
      request.session!.userId,
      request.params.workspaceId ?? "",
    );
    return true;
  }
}
