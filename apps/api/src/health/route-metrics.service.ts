import { Injectable } from "@nestjs/common";

interface RouteMetricsEntry {
  count: number;
  totalDurationMs: number;
  statusCounts: Map<number, number>;
}

/**
 * In-memory HTTP request counters, keyed by method and the Express route
 * *pattern* (e.g. "/workspaces/:workspaceId/incidents"), never the raw
 * URL. That keeps cardinality bounded to the number of declared routes,
 * regardless of how many distinct workspace/monitor/incident IDs appear
 * in real traffic.
 */
@Injectable()
export class RouteMetricsService {
  private readonly entries = new Map<string, RouteMetricsEntry>();

  record(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
  ): void {
    const key = `${method} ${route}`;
    const entry = this.entries.get(key) ?? {
      count: 0,
      totalDurationMs: 0,
      statusCounts: new Map<number, number>(),
    };
    entry.count += 1;
    entry.totalDurationMs += durationMs;
    entry.statusCounts.set(
      statusCode,
      (entry.statusCounts.get(statusCode) ?? 0) + 1,
    );
    this.entries.set(key, entry);
  }

  snapshot(): ReadonlyMap<string, Readonly<RouteMetricsEntry>> {
    return this.entries;
  }
}
