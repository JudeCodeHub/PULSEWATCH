import type { IncomingMessage, OutgoingHttpHeaders } from "node:http";
import { requestSingleHop } from "./outbound-request.js";

export const MAX_RESPONSE_HEADER_BYTES = 16 * 1024;
export const MAX_RESPONSE_BODY_BYTES = 64 * 1024;
export const MAX_CONCURRENT_OUTBOUND_CONNECTIONS = 20;

export class OutboundLimitError extends Error {
  constructor(readonly code: "DEADLINE_EXCEEDED") {
    super("Outbound request exceeded its absolute deadline.");
    this.name = "OutboundLimitError";
  }
}

export class ConnectionLimiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(readonly limit: number) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError("Connection limit must be a positive integer.");
    }
  }

  async acquire(signal?: AbortSignal): Promise<() => void> {
    signal?.throwIfAborted();
    if (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          signal?.removeEventListener("abort", aborted);
          resolve();
        };
        const aborted = () => {
          const index = this.waiting.indexOf(resume);
          if (index >= 0) this.waiting.splice(index, 1);
          reject(signal?.reason);
        };
        this.waiting.push(resume);
        signal?.addEventListener("abort", aborted, { once: true });
      });
    }
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      this.waiting.shift()?.();
    };
  }
}

const outboundConnections = new ConnectionLimiter(
  MAX_CONCURRENT_OUTBOUND_CONNECTIONS,
);

export interface BoundedResponse {
  statusCode: number;
  bodyBytes: number;
  bodyTruncated: boolean;
  retryAfter: string | null;
}

export interface BoundedRequestDependencies {
  request(
    target: URL,
    method: "GET" | "HEAD" | "POST",
    headers: OutgoingHttpHeaders,
    signal: AbortSignal,
    maxHeaderSize: number,
    body?: Buffer,
  ): Promise<IncomingMessage>;
  limiter: ConnectionLimiter;
}

const defaultDependencies: BoundedRequestDependencies = {
  request: (target, method, headers, signal, maxHeaderSize, body) =>
    requestSingleHop(
      target,
      method,
      headers,
      undefined,
      {
        signal,
        maxHeaderSize,
      },
      body,
    ),
  limiter: outboundConnections,
};

async function consumeBoundedBody(
  response: IncomingMessage,
): Promise<Pick<BoundedResponse, "bodyBytes" | "bodyTruncated">> {
  let bodyBytes = 0;
  for await (const rawChunk of response) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
    const remaining = MAX_RESPONSE_BODY_BYTES - bodyBytes;
    bodyBytes += Math.min(chunk.length, Math.max(remaining, 0));
    if (chunk.length > remaining) {
      response.destroy();
      return { bodyBytes, bodyTruncated: true };
    }
  }
  return { bodyBytes, bodyTruncated: false };
}

export async function requestBounded(
  target: URL,
  method: "GET" | "HEAD" | "POST",
  timeoutMs: number,
  headers: OutgoingHttpHeaders = {},
  dependencies: BoundedRequestDependencies = defaultDependencies,
  body?: Buffer,
): Promise<BoundedResponse> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new OutboundLimitError("DEADLINE_EXCEEDED");
      controller.abort(error);
      reject(error);
    }, timeoutMs);
    timer.unref();
  });
  const release = await Promise.race([
    dependencies.limiter.acquire(controller.signal),
    deadline,
  ]);

  try {
    return await Promise.race([
      (async () => {
        const response = await dependencies.request(
          target,
          method,
          headers,
          controller.signal,
          MAX_RESPONSE_HEADER_BYTES,
          body,
        );
        const responseBody = await consumeBoundedBody(response);
        return {
          statusCode: response.statusCode ?? 0,
          retryAfter: Array.isArray(response.headers?.["retry-after"])
            ? (response.headers["retry-after"][0] ?? null)
            : (response.headers?.["retry-after"] ?? null),
          ...responseBody,
        };
      })(),
      deadline,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
    release();
  }
}
