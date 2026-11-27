import { DnsPolicyError } from "./dns-policy.js";
import { MonitorUrlPolicyError } from "./monitor-validation.js";
import { OutboundLimitError } from "./bounded-request.js";
import { OutboundPeerError } from "./outbound-connection.js";
import {
  executeProbe,
  type ProbeExecutionInput,
  type ProbeMetadata,
} from "./probe-executor.js";

export type ProbeOutcome = "SUCCESS" | "FAILURE" | "SYSTEM_ERROR";
export type ProbeFailureCategory =
  "ENDPOINT" | "BLOCKED_TARGET" | "WORKER" | "LOCAL_INFRASTRUCTURE";

export interface ClassifiedProbeResult {
  outcome: ProbeOutcome;
  failureCategory: ProbeFailureCategory | null;
  safeErrorCode: string | null;
  statusCode: number | null;
  durationMs: number | null;
}

export class WorkerExecutionError extends Error {
  constructor(readonly safeCode = "WORKER_FAILURE") {
    super("Probe worker failed before producing a target observation.");
    this.name = "WorkerExecutionError";
  }
}

export class LocalInfrastructureError extends Error {
  constructor(readonly safeCode = "PROBE_INFRASTRUCTURE_UNAVAILABLE") {
    super("Required local probe infrastructure is unavailable.");
    this.name = "LocalInfrastructureError";
  }
}

export interface ClassifiedProbeInput extends ProbeExecutionInput {
  acceptedStatusRanges: ReadonlyArray<{ from: number; to: number }>;
  maxLatencyMs?: number | null;
}

function systemFailure(
  failureCategory: Exclude<ProbeFailureCategory, "ENDPOINT">,
  safeErrorCode: string,
): ClassifiedProbeResult {
  return {
    outcome: "SYSTEM_ERROR",
    failureCategory,
    safeErrorCode,
    statusCode: null,
    durationMs: null,
  };
}

function classifyThrown(error: unknown): ClassifiedProbeResult {
  if (error instanceof OutboundLimitError) {
    return endpointFailure("TARGET_TIMEOUT");
  }
  if (error instanceof DnsPolicyError) {
    return error.code === "DNS_NONPUBLIC_ANSWER"
      ? systemFailure("BLOCKED_TARGET", "TARGET_BLOCKED")
      : endpointFailure("DNS_ERROR");
  }
  if (
    error instanceof OutboundPeerError ||
    error instanceof MonitorUrlPolicyError
  ) {
    return systemFailure("BLOCKED_TARGET", "TARGET_BLOCKED");
  }
  if (error instanceof LocalInfrastructureError) {
    return systemFailure("LOCAL_INFRASTRUCTURE", error.safeCode);
  }
  if (error instanceof WorkerExecutionError) {
    return systemFailure("WORKER", error.safeCode);
  }
  const code = (error as { code?: unknown } | undefined)?.code;
  if (
    typeof code === "string" &&
    (code.startsWith("ERR_TLS") ||
      code.startsWith("CERT_") ||
      code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
      code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE")
  ) {
    return endpointFailure("TLS_ERROR");
  }
  return systemFailure("WORKER", "WORKER_FAILURE");
}

function endpointFailure(
  safeErrorCode: string,
  metadata?: ProbeMetadata,
): ClassifiedProbeResult {
  return {
    outcome: "FAILURE",
    failureCategory: "ENDPOINT",
    safeErrorCode,
    statusCode: metadata?.statusCode ?? null,
    durationMs: metadata?.durationMs ?? null,
  };
}

export async function runClassifiedProbe(
  input: ClassifiedProbeInput,
  execute: (
    input: ProbeExecutionInput,
  ) => Promise<ProbeMetadata> = executeProbe,
): Promise<ClassifiedProbeResult> {
  let metadata: ProbeMetadata;
  try {
    metadata = await execute(input);
  } catch (error) {
    return classifyThrown(error);
  }
  const accepted = input.acceptedStatusRanges.some(
    ({ from, to }) => metadata.statusCode >= from && metadata.statusCode <= to,
  );
  if (!accepted) return endpointFailure("STATUS_ASSERTION_FAILED", metadata);
  if (input.maxLatencyMs != null && metadata.durationMs > input.maxLatencyMs) {
    return endpointFailure("LATENCY_ASSERTION_FAILED", metadata);
  }
  return {
    outcome: "SUCCESS",
    failureCategory: null,
    safeErrorCode: null,
    statusCode: metadata.statusCode,
    durationMs: metadata.durationMs,
  };
}
