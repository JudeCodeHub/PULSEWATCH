export interface MonitorMaintenanceInterval {
  windowId: string;
  monitorId: string;
  startsAt: Date;
  endsAt: Date;
  cancelledAt?: Date | null;
}

export interface EffectiveMaintenanceInterval {
  monitorId: string;
  startsAt: Date;
  endsAt: Date;
  windowIds: string[];
}

export function unionMaintenanceIntervals(
  intervals: readonly MonitorMaintenanceInterval[],
): EffectiveMaintenanceInterval[] {
  const active = intervals
    .filter(({ cancelledAt }) => !cancelledAt)
    .map((interval) => {
      const startsAt = new Date(interval.startsAt);
      const endsAt = new Date(interval.endsAt);
      if (
        !interval.windowId ||
        !interval.monitorId ||
        !Number.isFinite(startsAt.getTime()) ||
        !Number.isFinite(endsAt.getTime()) ||
        endsAt <= startsAt
      ) {
        throw new RangeError("Maintenance interval is invalid.");
      }
      return { ...interval, startsAt, endsAt };
    })
    .sort(
      (left, right) =>
        left.monitorId.localeCompare(right.monitorId) ||
        left.startsAt.getTime() - right.startsAt.getTime() ||
        left.endsAt.getTime() - right.endsAt.getTime() ||
        left.windowId.localeCompare(right.windowId),
    );

  const effective: EffectiveMaintenanceInterval[] = [];
  for (const interval of active) {
    const previous = effective.at(-1);
    if (
      previous?.monitorId === interval.monitorId &&
      interval.startsAt <= previous.endsAt
    ) {
      if (interval.endsAt > previous.endsAt) {
        previous.endsAt = new Date(interval.endsAt);
      }
      previous.windowIds.push(interval.windowId);
      continue;
    }
    effective.push({
      monitorId: interval.monitorId,
      startsAt: new Date(interval.startsAt),
      endsAt: new Date(interval.endsAt),
      windowIds: [interval.windowId],
    });
  }
  return effective;
}

export function maintenanceCoversInstant(
  intervals: readonly EffectiveMaintenanceInterval[],
  monitorId: string,
  instant: Date,
): boolean {
  const timestamp = instant.getTime();
  if (!Number.isFinite(timestamp)) throw new RangeError("Instant is invalid.");
  return intervals.some(
    (interval) =>
      interval.monitorId === monitorId &&
      interval.startsAt.getTime() <= timestamp &&
      timestamp < interval.endsAt.getTime(),
  );
}
