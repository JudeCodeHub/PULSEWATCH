import {
  PublicComponentNotice,
  PublicComponentState,
} from "./public-status.dto.js";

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

export interface ComponentDerivationInput {
  health: MonitorHealth;
  hasActiveIncident: boolean;
  hasActiveMaintenance: boolean;
}

export interface ComponentDerivationResult {
  state: PublicComponentState;
  notice: PublicComponentNotice;
}

/**
 * PRD FR-10 precedence: active maintenance beats every other signal; a
 * stale/pending/paused monitor is Unknown next; an active incident is
 * Disrupted; anything else (fresh healthy or subthreshold failure) is
 * Operational, with a non-disclosing notice while failures are building.
 */
export function deriveComponentState(
  input: ComponentDerivationInput,
): ComponentDerivationResult {
  if (input.hasActiveMaintenance) {
    return { state: PublicComponentState.MAINTENANCE, notice: null };
  }
  if (
    input.health === "UNKNOWN" ||
    input.health === "PENDING" ||
    input.health === "PAUSED"
  ) {
    return { state: PublicComponentState.UNKNOWN, notice: null };
  }
  if (input.hasActiveIncident) {
    return { state: PublicComponentState.DISRUPTED, notice: null };
  }
  if (input.health === "SUSPECTED_FAILURE") {
    return {
      state: PublicComponentState.OPERATIONAL,
      notice: PublicComponentNotice.INVESTIGATING,
    };
  }
  return { state: PublicComponentState.OPERATIONAL, notice: null };
}

/**
 * Overall precedence mirrors component precedence so a single disrupted
 * component cannot be hidden behind an Operational summary, and gaps in
 * monitoring are never silently reported as healthy.
 */
export function deriveOverallState(
  componentStates: readonly PublicComponentState[],
): PublicComponentState {
  if (componentStates.length === 0) {
    return PublicComponentState.OPERATIONAL;
  }
  if (componentStates.includes(PublicComponentState.DISRUPTED)) {
    return PublicComponentState.DISRUPTED;
  }
  if (componentStates.includes(PublicComponentState.UNKNOWN)) {
    return PublicComponentState.UNKNOWN;
  }
  if (componentStates.includes(PublicComponentState.MAINTENANCE)) {
    return PublicComponentState.MAINTENANCE;
  }
  return PublicComponentState.OPERATIONAL;
}
