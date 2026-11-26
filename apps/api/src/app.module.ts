import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { ExamplesController } from "./examples.controller.js";
import { AuthModule } from "./auth/auth.module.js";
import { WorkspaceModule } from "./workspaces/workspace.module.js";
import { MonitorModule } from "./monitors/monitor.module.js";

@Module({
  imports: [AuthModule, WorkspaceModule, MonitorModule],
  controllers: [AppController, ExamplesController],
})
export class AppModule {}
