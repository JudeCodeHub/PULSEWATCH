import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceController } from "./workspace.controller.js";
import { WorkspaceService } from "./workspace.service.js";
import { WorkspaceAuthorizationService } from "./workspace-authorization.service.js";
import { WorkspaceGuard } from "./workspace.guard.js";
import { WorkspacePermissionGuard } from "./workspace-permission.guard.js";
import { InvitationService } from "./invitation.service.js";
import { MemberService } from "./member.service.js";

@Module({
  imports: [AuthModule],
  controllers: [WorkspaceController],
  providers: [
    WorkspaceAuthorizationService,
    WorkspaceGuard,
    WorkspacePermissionGuard,
    InvitationService,
    MemberService,
    WorkspaceService,
  ],
  exports: [
    WorkspaceAuthorizationService,
    WorkspaceGuard,
    WorkspacePermissionGuard,
  ],
})
export class WorkspaceModule {}
