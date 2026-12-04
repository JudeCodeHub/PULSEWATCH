import { Controller, Get, Header, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { MetricsTokenGuard } from "./metrics-token.guard.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { SchedulerMetricsService } from "./scheduler-metrics.service.js";
import type { SchedulerMetricsSnapshot } from "./scheduler-metrics.service.js";

function renderMetric(
  name: string,
  help: string,
  type: "gauge" | "counter",
  value: number,
): string {
  return `# HELP ${name} ${help}\n# TYPE ${name} ${type}\n${name} ${value}\n`;
}

function renderSnapshot(snapshot: SchedulerMetricsSnapshot): string {
  return [
    renderMetric(
      "pulsewatch_scheduler_due_lag_seconds",
      "Seconds since the longest-overdue enabled monitor became due.",
      "gauge",
      snapshot.dueLagSeconds,
    ),
    renderMetric(
      "pulsewatch_scheduler_due_monitors",
      "Enabled monitors currently overdue for a new check run.",
      "gauge",
      snapshot.dueMonitorsCount,
    ),
    renderMetric(
      "pulsewatch_outbox_pending_events",
      "Undispatched check-run dispatch outbox events.",
      "gauge",
      snapshot.outboxPendingCount,
    ),
    renderMetric(
      "pulsewatch_outbox_due_events",
      "Undispatched check-run dispatch outbox events past their retry time.",
      "gauge",
      snapshot.outboxDueCount,
    ),
    renderMetric(
      "pulsewatch_outbox_oldest_undispatched_age_seconds",
      "Age of the oldest undispatched check-run dispatch outbox event.",
      "gauge",
      snapshot.outboxOldestUndispatchedAgeSeconds,
    ),
    renderMetric(
      "pulsewatch_check_runs_completed_total",
      "Check runs completed in the last hour.",
      "gauge",
      snapshot.completedRunsCount,
    ),
    renderMetric(
      "pulsewatch_check_results_unknown_total",
      "Check results with an unknown outcome in the last hour.",
      "gauge",
      snapshot.unknownResultsCount,
    ),
  ].join("");
}

@ApiTags("Operations")
@Controller("metrics")
@UseGuards(MetricsTokenGuard)
export class MetricsExportController {
  constructor(private readonly schedulerMetrics: SchedulerMetricsService) {}

  @Get()
  @Header("Content-Type", "text/plain; version=0.0.4")
  async metrics(): Promise<string> {
    return renderSnapshot(await this.schedulerMetrics.snapshot());
  }
}
