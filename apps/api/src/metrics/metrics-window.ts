import { BadRequestException } from "@nestjs/common";
import type { MetricsWindow } from "./metrics.dto.js";

const WINDOW_HOURS: Record<MetricsWindow, number> = {
  "24h": 24,
  "7d": 7 * 24,
  "30d": 30 * 24,
};
const HOUR_MS = 60 * 60 * 1_000;
export const MAX_HISTORICAL_BUCKETS = 180 * 24;

export function resolveMetricsWindow(window: MetricsWindow, now = new Date()) {
  const endMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    now.getUTCHours(),
  );
  return {
    startsAt: new Date(endMs - WINDOW_HOURS[window] * 60 * 60 * 1_000),
    endsAt: new Date(endMs),
  };
}

export function resolveHistoricalRange(
  from: string,
  to: string,
  now = new Date(),
) {
  const startsAt = new Date(from);
  const endsAt = new Date(to);
  const startMs = startsAt.getTime();
  const endMs = endsAt.getTime();
  const completedHour = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    now.getUTCHours(),
  );
  const bucketCount = (endMs - startMs) / HOUR_MS;
  if (
    !Number.isInteger(bucketCount) ||
    bucketCount < 1 ||
    bucketCount > MAX_HISTORICAL_BUCKETS ||
    startMs % HOUR_MS !== 0 ||
    endMs % HOUR_MS !== 0 ||
    endMs > completedHour
  ) {
    throw new BadRequestException({
      code: "INVALID_METRICS_RANGE",
      message:
        "Historical range must contain 1 to 4320 completed UTC hourly buckets.",
    });
  }
  return { startsAt, endsAt, bucketCount };
}

export interface CheckHistoryCursor {
  scheduledAt: Date;
  id: string;
}

export function encodeCheckHistoryCursor(cursor: CheckHistoryCursor) {
  return Buffer.from(
    JSON.stringify([cursor.scheduledAt.toISOString(), cursor.id]),
  ).toString("base64url");
}

export function decodeCheckHistoryCursor(value: string): CheckHistoryCursor {
  try {
    const decoded: unknown = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      !Array.isArray(decoded) ||
      decoded.length !== 2 ||
      typeof decoded[0] !== "string" ||
      typeof decoded[1] !== "string"
    ) {
      throw new Error("Invalid cursor payload.");
    }
    const scheduledAt = new Date(decoded[0]);
    if (!Number.isFinite(scheduledAt.getTime()) || decoded[1].length === 0) {
      throw new Error("Invalid cursor values.");
    }
    return { scheduledAt, id: decoded[1] };
  } catch {
    throw new BadRequestException({
      code: "INVALID_CURSOR",
      message: "Check-history cursor is invalid.",
    });
  }
}
