import type { OutgoingHttpHeaders } from "node:http";
import {
  requestBounded,
  type BoundedResponse,
} from "../monitors/bounded-request.js";
import { normalizeOutboundHeaders } from "../monitors/header-policy.js";
import { canonicalizeMonitorTarget } from "../monitors/monitor-validation.js";

export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

export interface WebhookConnectorDependencies {
  request(
    target: URL,
    method: "POST",
    timeoutMs: number,
    headers: OutgoingHttpHeaders,
    body: Buffer,
  ): Promise<BoundedResponse>;
}

const defaultDependencies: WebhookConnectorDependencies = {
  request: (target, method, timeoutMs, headers, body) =>
    requestBounded(target, method, timeoutMs, headers, undefined, body),
};

export async function sendWebhookSafely(
  input: {
    url: string;
    rawBody: Buffer;
    headers: Readonly<Record<string, string>>;
    timeoutMs: number;
  },
  dependencies: WebhookConnectorDependencies = defaultDependencies,
) {
  const target = new URL(canonicalizeMonitorTarget(input.url));
  if (target.protocol !== "https:" || (target.port && target.port !== "443")) {
    throw new Error("INVALID_WEBHOOK_TARGET");
  }
  if (input.rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
    throw new Error("WEBHOOK_BODY_TOO_LARGE");
  }
  const headers = normalizeOutboundHeaders(input.headers);
  return dependencies.request(
    target,
    "POST",
    input.timeoutMs,
    headers,
    input.rawBody,
  );
}
