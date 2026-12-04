import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { ExamplesController } from "./examples.controller.js";
import { AuthModule } from "./auth/auth.module.js";
import { WorkspaceModule } from "./workspaces/workspace.module.js";
import { MonitorModule } from "./monitors/monitor.module.js";
import { IncidentModule } from "./incidents/incident.module.js";
import { MaintenanceModule } from "./maintenance/maintenance.module.js";
import { AlertDestinationModule } from "./alerts/alert-destination.module.js";
import { MetricsModule } from "./metrics/metrics.module.js";
import { WorkspaceUpdateModule } from "./workspace-updates/workspace-update.module.js";
import { StatusPageModule } from "./status-pages/status-page.module.js";
import { AuditLogModule } from "./audit/audit-log.module.js";
import { HealthModule } from "./health/health.module.js";

@Module({
  imports: [
    AuthModule,
    WorkspaceModule,
    MonitorModule,
    IncidentModule,
    MaintenanceModule,
    AlertDestinationModule,
    MetricsModule,
    WorkspaceUpdateModule,
    StatusPageModule,
    AuditLogModule,
    HealthModule,
  ],
  controllers: [AppController, ExamplesController],
})
export class AppModule {}
