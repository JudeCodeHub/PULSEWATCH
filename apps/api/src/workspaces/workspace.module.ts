import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceController } from "./workspace.controller.js";
import { WorkspaceService } from "./workspace.service.js";
import { WorkspaceAuthorizationService } from "./workspace-authorization.service.js";
import { WorkspaceGuard } from "./workspace.guard.js";

@Module({
  imports: [AuthModule],
  controllers: [WorkspaceController],
  providers: [WorkspaceAuthorizationService, WorkspaceGuard, WorkspaceService],
  exports: [WorkspaceAuthorizationService, WorkspaceGuard],
})
export class WorkspaceModule {}
