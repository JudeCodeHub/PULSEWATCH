import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { DatabaseMetricsService } from "./database-metrics.service.js";
import { HealthController } from "./health.controller.js";
import { MetricsExportController } from "./metrics-export.controller.js";
import { MetricsTokenGuard } from "./metrics-token.guard.js";
import { NotificationMetricsService } from "./notification-metrics.service.js";
import { RouteMetricsService } from "./route-metrics.service.js";
import { SchedulerMetricsService } from "./scheduler-metrics.service.js";
import { WorkerMetricsService } from "./worker-metrics.service.js";

@Module({
  imports: [AuthModule],
  controllers: [HealthController, MetricsExportController],
  providers: [
    MetricsTokenGuard,
    SchedulerMetricsService,
    WorkerMetricsService,
    DatabaseMetricsService,
    NotificationMetricsService,
    RouteMetricsService,
  ],
})
export class HealthModule {}
