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

const defaultDependencies: SingleHopRequestDependencies = {
  connect: (target) => connectPinnedTarget(target),
  requestHttp: (options, onResponse) => http.request(options, onResponse),
  requestHttps: (options, onResponse) => https.request(options, onResponse),
};

export async function requestSingleHop(
  target: URL,
  method: "GET" | "HEAD",
  headers: OutgoingHttpHeaders = {},
  dependencies: SingleHopRequestDependencies = defaultDependencies,
): Promise<IncomingMessage> {
  const connection = await dependencies.connect(target);
  const requestFactory =
    target.protocol === "https:"
      ? dependencies.requestHttps
      : dependencies.requestHttp;

  return new Promise((resolve, reject) => {
    let request: ClientRequest;
    try {
      request = requestFactory(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || undefined,
          method,
          path: `${target.pathname}${target.search}`,
          headers: { ...headers, host: connection.hostHeader },
          setHost: false,
          agent: false,
          createConnection: () => connection.socket,
        },
        (response) => {
          request.off("error", failed);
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
    const failed = (error: Error) => {
      connection.socket.destroy();
      reject(error);
    };
    request.once("error", failed);
    request.end();
  });
}
