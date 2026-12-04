"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "../lib/api-client";

const POLL_INTERVAL_MS = 30_000;

/**
 * PRD §13 "Redis unavailable" row: PostgreSQL-backed reads keep working,
 * but checks become delayed/unknown while the queue is down, so the UI
 * must say so rather than silently look current. Polls
 * /platform-status (session-gated, backed by RedisHealthService)
 * instead of relying on any single page load, since the outage can
 * start or end at any time during a session.
 */
export function MonitoringDelayBanner() {
  const [redisAvailable, setRedisAvailable] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await apiRequest<{ redisAvailable: boolean }>(
          "/api/v1/platform-status",
        );
        if (!cancelled) setRedisAvailable(status.redisAvailable);
      } catch {
        // Leave the last known state; a failed poll is not itself
        // evidence of a Redis outage (it could be any transient error).
      }
    };
    void poll();
    const interval = globalThis.setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      globalThis.clearInterval(interval);
    };
  }, []);

  if (redisAvailable) return null;

  return (
    <div className="monitoring-delay-banner" role="status">
      Monitoring checks may be delayed or show as unknown while a platform
      component is degraded. Existing data is still accurate; new results may be
      slow to arrive.
    </div>
  );
}
