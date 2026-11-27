import { requestBounded, type BoundedResponse } from "./bounded-request.js";
import { normalizeOutboundHeaders } from "./header-policy.js";
import { canonicalizeMonitorTarget } from "./monitor-validation.js";

export interface ProbeExecutionInput {
  url: string;
  method: "GET" | "HEAD";
  timeoutMs: number;
  headers?: Record<string, string>;
}

export interface ProbeMetadata {
  statusCode: number;
  durationMs: number;
}

export interface ProbeExecutorDependencies {
  request(
    target: URL,
    method: "GET" | "HEAD",
    timeoutMs: number,
    headers: Readonly<Record<string, string>>,
  ): Promise<BoundedResponse>;
  monotonicNow(): bigint;
}

const defaultDependencies: ProbeExecutorDependencies = {
  request: (target, method, timeoutMs, headers) =>
    requestBounded(target, method, timeoutMs, headers),
  monotonicNow: () => process.hrtime.bigint(),
};

export async function executeProbe(
  input: ProbeExecutionInput,
  dependencies: ProbeExecutorDependencies = defaultDependencies,
): Promise<ProbeMetadata> {
  if (input.method !== "GET" && input.method !== "HEAD") {
    throw new TypeError("Probe method must be GET or HEAD.");
  }
  const target = new URL(canonicalizeMonitorTarget(input.url));
  const headers = normalizeOutboundHeaders(input.headers ?? {});
  const started = dependencies.monotonicNow();
  const response = await dependencies.request(
    target,
    input.method,
    input.timeoutMs,
    headers,
  );
  const completed = dependencies.monotonicNow();
  if (response.statusCode < 100 || response.statusCode > 599) {
    throw new Error("Target returned an invalid HTTP status.");
  }

  return {
    statusCode: response.statusCode,
    durationMs: Math.max(0, Math.round(Number(completed - started) / 1e6)),
  };
}
