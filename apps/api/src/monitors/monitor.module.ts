import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import { MonitorController } from "./monitor.controller.js";
import { MonitorService } from "./monitor.service.js";
import { ManualMonitorTestService } from "./manual-monitor-test.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [MonitorController],
  providers: [MonitorService, ManualMonitorTestService],
})
export class MonitorModule {}
