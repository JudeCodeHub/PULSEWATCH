import type { StructuredLogger } from "./structured-logger.js";
import type { RequestWithRequestId } from "./request-id.js";

interface LoggedRequest extends RequestWithRequestId {
  method: string;
  originalUrl?: string;
  url?: string;
}

interface LoggedResponse {
  statusCode: number;
  once(event: "finish", listener: () => void): void;
}

function requestPath(request: LoggedRequest): string {
  const rawUrl = request.originalUrl ?? request.url ?? "/";
  return rawUrl.split("?", 1)[0] || "/";
}

export function createRequestLoggingMiddleware(logger: StructuredLogger) {
  return (
    request: LoggedRequest,
    response: LoggedResponse,
    next: () => void,
  ): void => {
    const startedAt = process.hrtime.bigint();
    const rawUrl = request.originalUrl ?? request.url ?? "/";
    const requestId = request.requestId ?? "missing-request-id";

    logger.log(
      {
        event: "http.request.started",
        requestId,
        method: request.method,
        path: requestPath(request),
        query: rawUrl.includes("?")
          ? rawUrl.slice(rawUrl.indexOf("?") + 1)
          : undefined,
        headers: {
          authorization: request.headers.authorization,
          cookie: request.headers.cookie,
        },
      },
      "HttpRequest",
    );

    response.once("finish", () => {
      const durationMs =
        Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      logger.log(
        {
          event: "http.request.completed",
          requestId,
          method: request.method,
          path: requestPath(request),
          statusCode: response.statusCode,
          durationMs: Number(durationMs.toFixed(3)),
        },
        "HttpRequest",
      );
    });

    next();
  };
}
