import { Controller, Get, Header, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseMetricsService } from "./database-metrics.service.js";
import type { DatabaseMetricsSnapshot } from "./database-metrics.service.js";
import { MetricsTokenGuard } from "./metrics-token.guard.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { NotificationMetricsService } from "./notification-metrics.service.js";
import type { NotificationMetricsSnapshot } from "./notification-metrics.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RouteMetricsService } from "./route-metrics.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { SchedulerMetricsService } from "./scheduler-metrics.service.js";
import type { SchedulerMetricsSnapshot } from "./scheduler-metrics.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkerMetricsService } from "./worker-metrics.service.js";
import type { WorkerMetricsSnapshot } from "./worker-metrics.service.js";

function renderMetric(
  name: string,
  help: string,
  type: "gauge" | "counter",
  value: number,
): string {
  return `# HELP ${name} ${help}\n# TYPE ${name} ${type}\n${name} ${value}\n`;
}

function renderLabeledCounts(
  name: string,
  help: string,
  labelName: string,
  counts: ReadonlyMap<string, number>,
): string {
  const lines = [...counts.entries()].map(
    ([label, value]) => `${name}{${labelName}="${label}"} ${value}`,
  );
  return `# HELP ${name} ${help}\n# TYPE ${name} gauge\n${lines.join("\n")}${lines.length ? "\n" : ""}`;
}

function renderLabeledRows(
  name: string,
  help: string,
  type: "gauge" | "counter",
  rows: ReadonlyArray<{ labels: Record<string, string>; value: number }>,
): string {
  const lines = rows.map((row) => {
    const labelText = Object.entries(row.labels)
      .map(([key, value]) => `${key}="${value}"`)
      .join(",");
    return `${name}{${labelText}} ${row.value}`;
  });
  return `# HELP ${name} ${help}\n# TYPE ${name} ${type}\n${lines.join("\n")}${lines.length ? "\n" : ""}`;
}

function renderSchedulerSnapshot(snapshot: SchedulerMetricsSnapshot): string {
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

function renderWorkerSnapshot(snapshot: WorkerMetricsSnapshot): string {
  return [
    renderMetric(
      "pulsewatch_probe_active_leases",
      "Check runs currently leased and running on a probe worker.",
      "gauge",
      snapshot.activeLeasesCount,
    ),
    renderMetric(
      "pulsewatch_probe_worker_crashes_total",
      "Runs recovered by the reconciler after a worker crash in the last hour.",
      "gauge",
      snapshot.crashesCount,
    ),
    renderLabeledCounts(
      "pulsewatch_probe_result_codes_total",
      "Check results by safe error code in the last hour.",
      "code",
      snapshot.resultCodeCounts,
    ),
    renderMetric(
      "pulsewatch_probe_duration_avg_ms",
      "Average probe duration in the last hour.",
      "gauge",
      snapshot.durationAvgMs ?? 0,
    ),
    renderMetric(
      "pulsewatch_probe_duration_max_ms",
      "Maximum probe duration in the last hour.",
      "gauge",
      snapshot.durationMaxMs ?? 0,
    ),
    renderMetric(
      "pulsewatch_probe_worker_configured_concurrency",
      "Configured PROBE_WORKER_CONCURRENCY.",
      "gauge",
      snapshot.configuredConcurrency,
    ),
  ].join("");
}

function renderDatabaseSnapshot(snapshot: DatabaseMetricsSnapshot): string {
  return [
    renderMetric(
      "pulsewatch_database_connections_total",
      "Postgres backend connections to this database, across every process.",
      "gauge",
      snapshot.totalConnections,
    ),
    renderMetric(
      "pulsewatch_database_connections_active",
      "Postgres backend connections currently executing a query.",
      "gauge",
      snapshot.activeConnections,
    ),
    renderMetric(
      "pulsewatch_database_connections_idle",
      "Postgres backend connections currently idle.",
      "gauge",
      snapshot.idleConnections,
    ),
  ].join("");
}

function renderNotificationSnapshot(
  snapshot: NotificationMetricsSnapshot,
): string {
  return (
    [
      renderMetric(
        "pulsewatch_delivery_delay_avg_seconds",
        "Average seconds from delivery creation to a terminal status in the last hour.",
        "gauge",
        snapshot.deliveryDelayAvgSeconds ?? 0,
      ),
      renderMetric(
        "pulsewatch_delivery_delay_max_seconds",
        "Maximum seconds from delivery creation to a terminal status in the last hour.",
        "gauge",
        snapshot.deliveryDelayMaxSeconds ?? 0,
      ),
    ].join("") +
    renderLabeledRows(
      "pulsewatch_provider_failures_total",
      "Delivery attempt failures by destination type and outcome in the last hour.",
      "gauge",
      snapshot.providerFailures.map((failure) => ({
        labels: {
          destination_type: failure.destinationType,
          outcome: failure.outcome,
        },
        value: failure.count,
      })),
    )
  );
}

function renderRouteMetrics(routeMetrics: RouteMetricsService): string {
  const requestRows: Array<{ labels: Record<string, string>; value: number }> =
    [];
  const durationRows: Array<{
    labels: Record<string, string>;
    value: number;
  }> = [];
  for (const [key, entry] of routeMetrics.snapshot()) {
    const [method, route] = key.split(" ", 2);
    for (const [statusCode, count] of entry.statusCounts) {
      requestRows.push({
        labels: {
          method: method ?? "UNKNOWN",
          route: route ?? "unmatched",
          status_code: String(statusCode),
        },
        value: count,
      });
    }
    durationRows.push({
      labels: { method: method ?? "UNKNOWN", route: route ?? "unmatched" },
      value: entry.count === 0 ? 0 : entry.totalDurationMs / entry.count,
    });
  }
  return (
    renderLabeledRows(
      "pulsewatch_http_requests_total",
      "HTTP requests by method, route pattern, and status code.",
      "counter",
      requestRows,
    ) +
    renderLabeledRows(
      "pulsewatch_http_request_duration_avg_ms",
      "Average HTTP request duration by method and route pattern.",
      "gauge",
      durationRows,
    )
  );
}

@ApiTags("Operations")
@Controller("metrics")
@UseGuards(MetricsTokenGuard)
export class MetricsExportController {
  constructor(
    private readonly schedulerMetrics: SchedulerMetricsService,
    private readonly workerMetrics: WorkerMetricsService,
    private readonly databaseMetrics: DatabaseMetricsService,
    private readonly notificationMetrics: NotificationMetricsService,
    private readonly routeMetrics: RouteMetricsService,
  ) {}

  @Get()
  @Header("Content-Type", "text/plain; version=0.0.4")
  async metrics(): Promise<string> {
    const [scheduler, worker, database, notification] = await Promise.all([
      this.schedulerMetrics.snapshot(),
      this.workerMetrics.snapshot(),
      this.databaseMetrics.snapshot(),
      this.notificationMetrics.snapshot(),
    ]);
    return (
      renderSchedulerSnapshot(scheduler) +
      renderWorkerSnapshot(worker) +
      renderDatabaseSnapshot(database) +
      renderNotificationSnapshot(notification) +
      renderRouteMetrics(this.routeMetrics)
    );
  }
}
