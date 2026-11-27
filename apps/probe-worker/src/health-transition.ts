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
