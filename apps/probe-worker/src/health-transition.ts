export const MONITOR_HEALTH_VALUES = [
  "PENDING",
  "HEALTHY",
  "SUSPECTED_FAILURE",
  "DOWN",
  "RECOVERING",
  "UNKNOWN",
  "PAUSED",
] as const;

export type MonitorHealth = (typeof MONITOR_HEALTH_VALUES)[number];

export type HealthSignal =
  | "PROBE_SUCCESS"
  | "PROBE_FAILURE"
  | "MONITORING_UNKNOWN"
  | "PAUSE"
  | "RESET"
  | "RECOVERY_CONFIRMED";

export interface HealthTransitionInput {
  current: MonitorHealth;
  lastObservedHealth: MonitorHealth | null;
  signal: HealthSignal;
  hasActiveIncident: boolean;
}

export interface HealthTransition {
  health: MonitorHealth;
  lastObservedHealth: MonitorHealth | null;
}

export interface PreIncidentState extends HealthTransition {
  failureStreak: number;
  recoveryStreak: number;
}

export interface PreIncidentTransition extends PreIncidentState {
  shouldOpenIncident: boolean;
}

export function transitionHealth(
  input: HealthTransitionInput,
): HealthTransition {
  switch (input.signal) {
    case "PAUSE":
      return {
        health: "PAUSED",
        lastObservedHealth: input.lastObservedHealth,
      };
    case "RESET":
      return {
        health: "PENDING",
        lastObservedHealth: input.lastObservedHealth,
      };
    case "MONITORING_UNKNOWN":
      return {
        health: "UNKNOWN",
        lastObservedHealth: input.lastObservedHealth,
      };
    case "PROBE_SUCCESS": {
      const health = input.hasActiveIncident ? "RECOVERING" : "HEALTHY";
      return { health, lastObservedHealth: health };
    }
    case "PROBE_FAILURE": {
      const health = input.hasActiveIncident ? "DOWN" : "SUSPECTED_FAILURE";
      return { health, lastObservedHealth: health };
    }
    case "RECOVERY_CONFIRMED":
      return { health: "HEALTHY", lastObservedHealth: "HEALTHY" };
  }
}

export function advancePreIncidentHealth(
  state: PreIncidentState,
  observation: "SUCCESS" | "FAILURE",
  failureThreshold: number,
): PreIncidentTransition {
  if (!Number.isInteger(failureThreshold) || failureThreshold < 1) {
    throw new RangeError("Failure threshold must be a positive integer.");
  }
  if (!Number.isInteger(state.failureStreak) || state.failureStreak < 0) {
    throw new RangeError("Failure streak must be a non-negative integer.");
  }
  if (observation === "SUCCESS") {
    const health = transitionHealth({
      current: state.health,
      lastObservedHealth: state.lastObservedHealth,
      signal: "PROBE_SUCCESS",
      hasActiveIncident: false,
    });
    return {
      ...health,
      failureStreak: 0,
      recoveryStreak: 0,
      shouldOpenIncident: false,
    };
  }
  const failureStreak = state.failureStreak + 1;
  const health = transitionHealth({
    current: state.health,
    lastObservedHealth: state.lastObservedHealth,
    signal: "PROBE_FAILURE",
    hasActiveIncident: false,
  });
  return {
    ...health,
    failureStreak,
    recoveryStreak: 0,
    shouldOpenIncident: failureStreak >= failureThreshold,
  };
}
