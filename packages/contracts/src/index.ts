export interface ProductIdentity {
  readonly name: string;
}

export interface ApiInformation extends ProductIdentity {
  readonly version: string;
}

export const PROBE_QUEUE_NAME = "pulsewatch-probes";
export const PROBE_JOB_NAME = "execute-check-run";

export interface CheckRunJobData {
  readonly runId: string;
  readonly workspaceId: string;
  readonly monitorId: string;
  readonly generation: number;
  readonly scheduledAt: string;
}

export {
  maintenanceCoversInstant,
  unionMaintenanceIntervals,
  type EffectiveMaintenanceInterval,
  type MonitorMaintenanceInterval,
} from "./maintenance.js";
