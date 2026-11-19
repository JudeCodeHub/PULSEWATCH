import { randomUUID } from "node:crypto";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export const REQUEST_ID_HEADER = "x-request-id";

export interface RequestWithRequestId {
  headers: Record<string, string | string[] | undefined>;
  requestId?: string;
}

export interface ResponseWithHeaders {
  setHeader(name: string, value: string): void;
}

export function getOrCreateRequestId(request: RequestWithRequestId): string {
  if (request.requestId) return request.requestId;

  const supplied = request.headers[REQUEST_ID_HEADER];
  const candidate = Array.isArray(supplied) ? supplied[0] : supplied;
  request.requestId =
    candidate && REQUEST_ID_PATTERN.test(candidate) ? candidate : randomUUID();

  return request.requestId;
}

export function requestIdMiddleware(
  request: RequestWithRequestId,
  response: ResponseWithHeaders,
  next: () => void,
): void {
  response.setHeader(REQUEST_ID_HEADER, getOrCreateRequestId(request));
  next();
}
