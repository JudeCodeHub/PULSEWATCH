import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import { MetricsController } from "./metrics.controller.js";
import { MetricsService } from "./metrics.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [MetricsController],
  providers: [MetricsService],
})
export class MetricsModule {}
