import type { RequestWithRequestId } from "./request-id.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const PUBLIC_AUTH_PATHS = new Set([
  "/api/v1/auth/register",
  "/api/v1/auth/verify-email",
  "/api/v1/auth/login",
  "/api/v1/auth/password-reset/request",
  "/api/v1/auth/password-reset/complete",
]);

interface OriginRequest extends RequestWithRequestId {
  method: string;
  originalUrl: string;
}

interface OriginResponse {
  status(code: number): OriginResponse;
  json(body: object): void;
}

function header(request: OriginRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export function isRequestOriginAllowed(
  request: OriginRequest,
  expectedOrigin: string,
): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;
  if (header(request, "sec-fetch-site") === "cross-site") return false;

  const origin = header(request, "origin");
  if (origin) return origin === expectedOrigin;

  const path = request.originalUrl.split("?", 1)[0] ?? "";
  return PUBLIC_AUTH_PATHS.has(path);
}

export function createCsrfOriginMiddleware(expectedOrigin: string) {
  return (
    request: OriginRequest,
    response: OriginResponse,
    next: () => void,
  ): void => {
    if (isRequestOriginAllowed(request, expectedOrigin)) {
      next();
      return;
    }
    response.status(403).json({
      code: "CROSS_SITE_REQUEST_REJECTED",
      message: "The request origin is not allowed.",
      requestId: request.requestId,
    });
  };
}

export function configuredWebOrigin(env = process.env): string {
  const value = env.WEB_ORIGIN;
  if (!value && env.NODE_ENV === "production") {
    throw new Error("WEB_ORIGIN is required in production.");
  }
  const url = new URL(value ?? "http://localhost:3000");
  if (url.origin !== value?.replace(/\/$/, "") && value) {
    throw new Error("WEB_ORIGIN must be an HTTP(S) origin.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("WEB_ORIGIN must be an HTTP(S) origin.");
  }
  return url.origin;
}
