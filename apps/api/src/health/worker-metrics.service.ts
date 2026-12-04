import { Injectable } from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const RESULT_WINDOW_MS = 60 * 60 * 1_000;
const DEFAULT_PROBE_WORKER_CONCURRENCY = 10;

/**
 * A worker crash leaves its lease to expire; the reconciler then marks the
 * run EXPIRED/INVALIDATED and writes a result carrying one of these two
 * safe codes (run-reconciler.ts). Counting them is how a crash becomes
 * observable from Postgres state alone.
 */
const CRASH_SAFE_ERROR_CODES = ["RUN_EXPIRED", "RUN_INVALIDATED"] as const;

export interface WorkerMetricsSnapshot {
  activeLeasesCount: number;
  crashesCount: number;
  resultCodeCounts: ReadonlyMap<string, number>;
  durationAvgMs: number | null;
  durationMaxMs: number | null;
  configuredConcurrency: number;
}

/**
 * Computes PRD §13's worker-lease and probe-outcome observability signals
 * directly from shared Postgres state. `safe_error_code` values are a
 * small fixed set of sanitized codes (probe-outcome.ts) — never a raw
 * target URL, header, or other secret — so they are safe to use as metric
 * labels.
 */
@Injectable()
export class WorkerMetricsService {
  constructor(private readonly database: DatabaseService) {}

  async snapshot(now = new Date()): Promise<WorkerMetricsSnapshot> {
    const windowStart = new Date(now.getTime() - RESULT_WINDOW_MS);
    const [activeLeasesCount, codeRows, duration] = await Promise.all([
      this.database.db.checkRun.count({
        where: { state: "RUNNING", leaseUntil: { gt: now } },
      }),
      this.database.db.$queryRaw<
        Array<{ safeErrorCode: string; resultCount: bigint }>
      >`
        SELECT safe_error_code AS "safeErrorCode", COUNT(*)::bigint AS "resultCount"
        FROM check_results
        WHERE safe_error_code IS NOT NULL
          AND completed_at >= ${windowStart}
        GROUP BY safe_error_code
      `,
      this.database.db.checkResult.aggregate({
        where: { completedAt: { gte: windowStart }, durationMs: { not: null } },
        _avg: { durationMs: true },
        _max: { durationMs: true },
      }),
    ]);
    const resultCodeCounts = new Map(
      codeRows.map((row) => [row.safeErrorCode, Number(row.resultCount)]),
    );
    const crashesCount = CRASH_SAFE_ERROR_CODES.reduce(
      (total, code) => total + (resultCodeCounts.get(code) ?? 0),
      0,
    );
    return {
      activeLeasesCount,
      crashesCount,
      resultCodeCounts,
      durationAvgMs: duration._avg.durationMs ?? null,
      durationMaxMs: duration._max.durationMs ?? null,
      configuredConcurrency: readConfiguredConcurrency(),
    };
  }
}

function readConfiguredConcurrency(): number {
  const raw = process.env.PROBE_WORKER_CONCURRENCY;
  const value = Number(raw);
  return raw !== undefined && /^\d+$/u.test(raw) && value >= 1 && value <= 100
    ? value
    : DEFAULT_PROBE_WORKER_CONCURRENCY;
}
