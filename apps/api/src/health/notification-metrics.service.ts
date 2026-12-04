import { Injectable } from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const WINDOW_MS = 60 * 60 * 1_000;

export interface ProviderFailureCount {
  destinationType: string;
  outcome: string;
  count: number;
}

export interface NotificationMetricsSnapshot {
  deliveryDelayAvgSeconds: number | null;
  deliveryDelayMaxSeconds: number | null;
  providerFailures: readonly ProviderFailureCount[];
}

/**
 * Both signals come from a small, fixed set of enum values
 * (AlertDestinationType, DeliveryAttemptOutcome) — never a raw provider
 * response body or destination address — so they are safe, bounded
 * metric labels.
 */
@Injectable()
export class NotificationMetricsService {
  constructor(private readonly database: DatabaseService) {}

  async snapshot(now = new Date()): Promise<NotificationMetricsSnapshot> {
    const windowStart = new Date(now.getTime() - WINDOW_MS);
    const [delayRows, failureRows] = await Promise.all([
      this.database.db.$queryRaw<
        Array<{ avgSeconds: number | null; maxSeconds: number | null }>
      >`
        SELECT
          AVG(EXTRACT(EPOCH FROM (updated_at - created_at)))::float AS "avgSeconds",
          MAX(EXTRACT(EPOCH FROM (updated_at - created_at)))::float AS "maxSeconds"
        FROM notification_deliveries
        WHERE status IN ('SUCCEEDED', 'FAILED')
          AND updated_at >= ${windowStart}
      `,
      this.database.db.$queryRaw<
        Array<{
          destinationType: string;
          outcome: string;
          failureCount: bigint;
        }>
      >`
        SELECT
          ad.type AS "destinationType",
          da.outcome AS "outcome",
          COUNT(*)::bigint AS "failureCount"
        FROM delivery_attempts AS da
        INNER JOIN notification_deliveries AS nd ON nd.id = da.delivery_id
        INNER JOIN alert_destinations AS ad ON ad.id = nd.destination_id
        WHERE da.outcome IN ('RETRYABLE_FAILURE', 'PERMANENT_FAILURE')
          AND da.attempted_at >= ${windowStart}
        GROUP BY ad.type, da.outcome
      `,
    ]);
    const delay = delayRows[0];
    return {
      deliveryDelayAvgSeconds: delay?.avgSeconds ?? null,
      deliveryDelayMaxSeconds: delay?.maxSeconds ?? null,
      providerFailures: failureRows.map((row) => ({
        destinationType: row.destinationType,
        outcome: row.outcome,
        count: Number(row.failureCount),
      })),
    };
  }
}
