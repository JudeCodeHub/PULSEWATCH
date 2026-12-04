import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import { StatusPageController } from "./status-page.controller.js";
import { StatusPageService } from "./status-page.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [StatusPageController],
  providers: [StatusPageService],
})
export class StatusPageModule {}
