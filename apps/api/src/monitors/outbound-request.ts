import http, {
  type ClientRequest,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type RequestOptions,
} from "node:http";
import https from "node:https";
import {
  connectPinnedTarget,
  type PinnedConnection,
} from "./outbound-connection.js";

export type OutboundRequestFactory = (
  options: RequestOptions,
  onResponse: (response: IncomingMessage) => void,
) => ClientRequest;

export interface SingleHopRequestDependencies {
  connect(target: URL): Promise<PinnedConnection>;
  requestHttp: OutboundRequestFactory;
  requestHttps: OutboundRequestFactory;
}

export interface SingleHopRequestLimits {
  signal?: AbortSignal;
  maxHeaderSize?: number;
}

const defaultDependencies: SingleHopRequestDependencies = {
  connect: (target) => connectPinnedTarget(target),
  requestHttp: (options, onResponse) => http.request(options, onResponse),
  requestHttps: (options, onResponse) => https.request(options, onResponse),
};

export async function requestSingleHop(
  target: URL,
  method: "GET" | "HEAD" | "POST",
  headers: OutgoingHttpHeaders = {},
  dependencies: SingleHopRequestDependencies = defaultDependencies,
  limits: SingleHopRequestLimits = {},
  body?: Buffer,
): Promise<IncomingMessage> {
  limits.signal?.throwIfAborted();
  const connection = await dependencies.connect(target);
  if (limits.signal?.aborted) {
    connection.socket.destroy();
    limits.signal.throwIfAborted();
  }
  const requestFactory =
    target.protocol === "https:"
      ? dependencies.requestHttps
      : dependencies.requestHttp;

  return new Promise((resolve, reject) => {
    let request: ClientRequest;
    const failed = (error: Error) => {
      limits.signal?.removeEventListener("abort", aborted);
      connection.socket.destroy();
      reject(error);
    };
    const aborted = () => {
      request?.destroy();
      failed(limits.signal?.reason ?? new Error("Request aborted."));
    };
    try {
      request = requestFactory(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || undefined,
          method,
          path: `${target.pathname}${target.search}`,
          headers: {
            ...headers,
            ...(body ? { "content-length": String(body.length) } : {}),
            host: connection.hostHeader,
          },
          setHost: false,
          agent: false,
          maxHeaderSize: limits.maxHeaderSize,
          createConnection: () => connection.socket,
        },
        (response) => {
          request.off("error", failed);
          limits.signal?.removeEventListener("abort", aborted);
          // Native requests are deliberately single-hop: 3xx responses are
          // returned to the caller and Location is never requested here.
          resolve(response);
        },
      );
    } catch (error) {
      connection.socket.destroy();
      reject(error);
      return;
    }
    request.once("error", failed);
    limits.signal?.addEventListener("abort", aborted, { once: true });
    request.end(body);
  });
}
