import { Injectable } from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

export interface DatabaseMetricsSnapshot {
  totalConnections: number;
  activeConnections: number;
  idleConnections: number;
}

/**
 * Reports connection pressure on the database itself (every process —
 * API, scheduler, probe worker, notification worker — sharing one
 * Postgres instance), rather than one process's own client-side pool,
 * since that is the shared resource that can actually be exhausted.
 */
@Injectable()
export class DatabaseMetricsService {
  constructor(private readonly database: DatabaseService) {}

  async snapshot(): Promise<DatabaseMetricsSnapshot> {
    const rows = await this.database.db.$queryRaw<
      Array<{ total: bigint; active: bigint; idle: bigint }>
    >`
      SELECT
        COUNT(*)::bigint AS total,
        COUNT(*) FILTER (WHERE state = 'active')::bigint AS active,
        COUNT(*) FILTER (WHERE state = 'idle')::bigint AS idle
      FROM pg_stat_activity
      WHERE datname = current_database()
    `;
    const row = rows[0];
    return {
      totalConnections: Number(row?.total ?? 0n),
      activeConnections: Number(row?.active ?? 0n),
      idleConnections: Number(row?.idle ?? 0n),
    };
  }
}
