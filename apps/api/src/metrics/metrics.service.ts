import { Injectable, NotFoundException } from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import {
  buildAvailabilityResponse,
  calculateObservedAvailability,
} from "./slot-duration.js";
import type {
  CheckHistoryQueryDto,
  HistoricalMetricsQueryDto,
  MetricsWindow,
} from "./metrics.dto.js";
import {
  decodeCheckHistoryCursor,
  encodeCheckHistoryCursor,
  resolveHistoricalRange,
  resolveMetricsWindow,
} from "./metrics-window.js";
import { calculateLatencyStatistics } from "./latency-statistics.js";

@Injectable()
export class MetricsService {
  constructor(private readonly database: DatabaseService) {}

  async summary(
    workspaceId: string,
    monitorId: string,
    window: MetricsWindow,
    now = new Date(),
  ) {
    await this.requireMonitor(workspaceId, monitorId);
    const range = resolveMetricsWindow(window, now);
    const aggregate = await this.database.db.hourlyRollup.aggregate({
      where: {
        workspaceId,
        monitorId,
        bucketStart: { gte: range.startsAt, lt: range.endsAt },
      },
      _sum: {
        healthyMs: true,
        failedMs: true,
        unknownMs: true,
        excludedMs: true,
        latencySumMs: true,
        latencyCount: true,
        failureCount: true,
      },
      _max: { maxLatencyMs: true },
      _count: { _all: true },
    });
    const rawResults = await this.database.db.checkResult.findMany({
      where: {
        workspaceId,
        monitorId,
        scheduledAt: { gte: range.startsAt, lt: range.endsAt },
      },
      select: { outcome: true, failureCategory: true, durationMs: true },
    });
    const rawLatency = calculateLatencyStatistics(
      rawResults.map((result) => ({
        outcome: result.outcome === "UNKNOWN" ? "SYSTEM_ERROR" : result.outcome,
        durationMs: result.durationMs,
        eligible:
          result.outcome === "SUCCESS" ||
          (result.outcome === "FAILURE" &&
            result.failureCategory === "ENDPOINT"),
      })),
    );
    const healthyMs = aggregate._sum.healthyMs ?? 0;
    const failedMs = aggregate._sum.failedMs ?? 0;
    const unknownMs = aggregate._sum.unknownMs ?? 0;
    const excludedMs = aggregate._sum.excludedMs ?? 0;
    const eligibleMs = healthyMs + failedMs + unknownMs;
    const latencyCount = aggregate._sum.latencyCount ?? 0;
    const latencySumMs = Number(aggregate._sum.latencySumMs ?? 0n);

    return {
      window,
      startsAt: range.startsAt,
      endsAt: range.endsAt,
      ...buildAvailabilityResponse(
        calculateObservedAvailability({
          healthyMs,
          failedMs,
          unknownMs,
          eligibleMs,
        }),
      ),
      durations: { healthyMs, failedMs, unknownMs, excludedMs, eligibleMs },
      latency: {
        meanMs: latencyCount === 0 ? null : latencySumMs / latencyCount,
        maxMs: aggregate._max.maxLatencyMs,
        p50Ms: rawLatency.p50Ms,
        p95Ms: rawLatency.p95Ms,
        sampleCount: rawLatency.sampleCount,
        failureCount: rawLatency.failureCount,
      },
      bucketCount: aggregate._count._all,
    };
  }

  async checkHistory(
    workspaceId: string,
    monitorId: string,
    query: CheckHistoryQueryDto,
  ) {
    await this.requireMonitor(workspaceId, monitorId);
    const cursor = query.cursor ? decodeCheckHistoryCursor(query.cursor) : null;
    const rows = await this.database.db.checkResult.findMany({
      where: {
        workspaceId,
        monitorId,
        ...(cursor
          ? {
              OR: [
                { scheduledAt: { lt: cursor.scheduledAt } },
                {
                  scheduledAt: cursor.scheduledAt,
                  id: { lt: cursor.id },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ scheduledAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      select: {
        id: true,
        runId: true,
        scheduledAt: true,
        startedAt: true,
        completedAt: true,
        outcome: true,
        failureCategory: true,
        statusCode: true,
        durationMs: true,
        region: true,
        safeErrorCode: true,
      },
    });
    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        hasMore && last
          ? encodeCheckHistoryCursor({
              scheduledAt: last.scheduledAt,
              id: last.id,
            })
          : null,
    };
  }

  async historical(
    workspaceId: string,
    monitorId: string,
    query: HistoricalMetricsQueryDto,
    now = new Date(),
  ) {
    await this.requireMonitor(workspaceId, monitorId);
    const range = resolveHistoricalRange(query.from, query.to, now);
    const rows = await this.database.db.hourlyRollup.findMany({
      where: {
        workspaceId,
        monitorId,
        bucketStart: { gte: range.startsAt, lt: range.endsAt },
      },
      orderBy: { bucketStart: "asc" },
      select: {
        bucketStart: true,
        healthyMs: true,
        failedMs: true,
        unknownMs: true,
        excludedMs: true,
        latencySumMs: true,
        latencyCount: true,
        maxLatencyMs: true,
        failureCount: true,
      },
    });

    return {
      startsAt: range.startsAt,
      endsAt: range.endsAt,
      bucket: query.bucket,
      expectedBucketCount: range.bucketCount,
      points: rows.map((row) => {
        const eligibleMs = row.healthyMs + row.failedMs + row.unknownMs;
        const latencySumMs = Number(row.latencySumMs);
        return {
          bucketStart: row.bucketStart,
          ...buildAvailabilityResponse(
            calculateObservedAvailability({
              healthyMs: row.healthyMs,
              failedMs: row.failedMs,
              unknownMs: row.unknownMs,
              eligibleMs,
            }),
          ),
          durations: {
            healthyMs: row.healthyMs,
            failedMs: row.failedMs,
            unknownMs: row.unknownMs,
            excludedMs: row.excludedMs,
            eligibleMs,
          },
          latency: {
            meanMs:
              row.latencyCount === 0 ? null : latencySumMs / row.latencyCount,
            maxMs: row.maxLatencyMs,
            sampleCount: row.latencyCount,
            failureCount: row.failureCount,
          },
        };
      }),
    };
  }

  private async requireMonitor(workspaceId: string, monitorId: string) {
    const monitor = await this.database.db.monitor.findFirst({
      where: { id: monitorId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!monitor) {
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "Resource not found.",
      });
    }
  }
}
