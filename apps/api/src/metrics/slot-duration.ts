export type SlotDurationCategory =
  "HEALTHY" | "FAILED" | "UNKNOWN" | "EXCLUDED";

export interface ReportingWindow {
  startsAt: Date;
  endsAt: Date;
}

export interface ExclusionInterval {
  startsAt: Date;
  endsAt: Date;
}

export interface ExpectedSlot {
  startsAt: Date;
  endsAt: Date;
  outcome?: "SUCCESS" | "FAILURE" | "SYSTEM_ERROR" | "SKIPPED" | null;
  failureCategory?:
    "ENDPOINT" | "BLOCKED_TARGET" | "WORKER" | "LOCAL_INFRASTRUCTURE" | null;
  excluded?: boolean;
}

export interface ClassifiedSlot extends ExpectedSlot {
  category: SlotDurationCategory;
  durationMs: number;
}

export interface SlotDurationTotals {
  windowMs: number;
  healthyMs: number;
  failedMs: number;
  unknownMs: number;
  excludedMs: number;
  eligibleMs: number;
  slots: ClassifiedSlot[];
}

export interface ObservedAvailabilityMetrics {
  availabilityPercent: number | null;
  coveragePercent: number | null;
  observedMs: number;
  eligibleMs: number;
}

export interface AvailabilityResponse {
  availabilityPercent: number | "N/A";
  coveragePercent: number | "N/A";
  coverageStatus: "COMPLETE" | "INCOMPLETE" | "NO_DATA";
}

const COMPLETE_COVERAGE_PERCENT = 95;

function instant(value: Date, field: string) {
  const milliseconds = value.getTime();
  if (!Number.isFinite(milliseconds)) {
    throw new TypeError(`${field} must be a valid instant.`);
  }
  return milliseconds;
}

export function classifyExpectedSlot(slot: ExpectedSlot): SlotDurationCategory {
  if (slot.excluded) return "EXCLUDED";
  if (slot.outcome === "SUCCESS") return "HEALTHY";
  if (slot.outcome === "FAILURE" && slot.failureCategory === "ENDPOINT") {
    return "FAILED";
  }
  return "UNKNOWN";
}

export function classifySlotDurations(
  window: ReportingWindow,
  slots: readonly ExpectedSlot[],
): SlotDurationTotals {
  const windowStart = instant(window.startsAt, "window.startsAt");
  const windowEnd = instant(window.endsAt, "window.endsAt");
  if (windowEnd <= windowStart) {
    throw new RangeError("Reporting window must have positive duration.");
  }
  if (slots.length === 0) {
    throw new RangeError("Expected slots must cover the reporting window.");
  }

  let boundary = windowStart;
  const totals = {
    healthyMs: 0,
    failedMs: 0,
    unknownMs: 0,
    excludedMs: 0,
  };
  const classified = slots.map((slot, index): ClassifiedSlot => {
    const startsAt = instant(slot.startsAt, `slots[${index}].startsAt`);
    const endsAt = instant(slot.endsAt, `slots[${index}].endsAt`);
    if (startsAt !== boundary) {
      throw new RangeError(
        startsAt < boundary
          ? "Expected slots overlap."
          : "Expected slots contain a gap.",
      );
    }
    if (endsAt <= startsAt || endsAt > windowEnd) {
      throw new RangeError("Expected slot has an invalid boundary.");
    }
    const durationMs = endsAt - startsAt;
    const category = classifyExpectedSlot(slot);
    if (category === "HEALTHY") totals.healthyMs += durationMs;
    else if (category === "FAILED") totals.failedMs += durationMs;
    else if (category === "UNKNOWN") totals.unknownMs += durationMs;
    else totals.excludedMs += durationMs;
    boundary = endsAt;
    return { ...slot, category, durationMs };
  });
  if (boundary !== windowEnd) {
    throw new RangeError("Expected slots do not reach the reporting boundary.");
  }

  const windowMs = windowEnd - windowStart;
  const classifiedMs =
    totals.healthyMs + totals.failedMs + totals.unknownMs + totals.excludedMs;
  if (classifiedMs !== windowMs) {
    throw new Error("SLOT_DURATION_PARTITION_MISMATCH");
  }
  return {
    windowMs,
    ...totals,
    eligibleMs: windowMs - totals.excludedMs,
    slots: classified,
  };
}

export function classifySlotDurationsWithExclusions(
  window: ReportingWindow,
  slots: readonly ExpectedSlot[],
  exclusions: readonly ExclusionInterval[],
): SlotDurationTotals {
  // Validate the original scheduled partition before introducing new boundaries.
  classifySlotDurations(window, slots);

  const windowStart = instant(window.startsAt, "window.startsAt");
  const windowEnd = instant(window.endsAt, "window.endsAt");
  const union = exclusions
    .map((interval, index) => {
      const startsAt = instant(
        interval.startsAt,
        `exclusions[${index}].startsAt`,
      );
      const endsAt = instant(interval.endsAt, `exclusions[${index}].endsAt`);
      if (endsAt <= startsAt) {
        throw new RangeError("Exclusion interval must have positive duration.");
      }
      return {
        startsAt: Math.max(startsAt, windowStart),
        endsAt: Math.min(endsAt, windowEnd),
      };
    })
    .filter((interval) => interval.startsAt < interval.endsAt)
    .sort((left, right) => left.startsAt - right.startsAt)
    .reduce<Array<{ startsAt: number; endsAt: number }>>((merged, interval) => {
      const previous = merged.at(-1);
      if (previous && interval.startsAt <= previous.endsAt) {
        previous.endsAt = Math.max(previous.endsAt, interval.endsAt);
      } else {
        merged.push({ ...interval });
      }
      return merged;
    }, []);

  const splitSlots = slots.flatMap((slot) => {
    const slotStart = slot.startsAt.getTime();
    const slotEnd = slot.endsAt.getTime();
    const boundaries = new Set([slotStart, slotEnd]);
    for (const interval of union) {
      if (interval.startsAt > slotStart && interval.startsAt < slotEnd) {
        boundaries.add(interval.startsAt);
      }
      if (interval.endsAt > slotStart && interval.endsAt < slotEnd) {
        boundaries.add(interval.endsAt);
      }
    }

    const ordered = [...boundaries].sort((left, right) => left - right);
    return ordered.slice(0, -1).map((startsAt, index): ExpectedSlot => {
      const endsAt = ordered[index + 1]!;
      const excluded = union.some(
        (interval) =>
          interval.startsAt <= startsAt && interval.endsAt >= endsAt,
      );
      return {
        ...slot,
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
        excluded: slot.excluded === true || excluded,
      };
    });
  });

  return classifySlotDurations(window, splitSlots);
}

export function calculateObservedAvailability(
  durations: Pick<
    SlotDurationTotals,
    "healthyMs" | "failedMs" | "unknownMs" | "eligibleMs"
  >,
): ObservedAvailabilityMetrics {
  const values = [
    durations.healthyMs,
    durations.failedMs,
    durations.unknownMs,
    durations.eligibleMs,
  ];
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new RangeError("Duration totals must be finite and non-negative.");
  }

  const observedMs = durations.healthyMs + durations.failedMs;
  if (observedMs + durations.unknownMs !== durations.eligibleMs) {
    throw new RangeError(
      "Eligible duration must equal observed plus unknown duration.",
    );
  }

  return {
    availabilityPercent:
      observedMs === 0 ? null : (durations.healthyMs / observedMs) * 100,
    coveragePercent:
      durations.eligibleMs === 0
        ? null
        : (observedMs / durations.eligibleMs) * 100,
    observedMs,
    eligibleMs: durations.eligibleMs,
  };
}

export function buildAvailabilityResponse(
  metrics: ObservedAvailabilityMetrics,
): AvailabilityResponse {
  const coverageStatus =
    metrics.coveragePercent === null
      ? "NO_DATA"
      : metrics.coveragePercent < COMPLETE_COVERAGE_PERCENT
        ? "INCOMPLETE"
        : "COMPLETE";

  return {
    availabilityPercent: metrics.availabilityPercent ?? "N/A",
    coveragePercent: metrics.coveragePercent ?? "N/A",
    coverageStatus,
  };
}
