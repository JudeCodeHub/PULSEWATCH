import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import { WorkspaceUpdateController } from "./workspace-update.controller.js";
import { WorkspaceUpdateStreamService } from "./workspace-update-stream.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [WorkspaceUpdateController],
  providers: [WorkspaceUpdateStreamService],
})
export class WorkspaceUpdateModule {}
