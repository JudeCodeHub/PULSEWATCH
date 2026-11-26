export interface ApiErrorBody {
  code: string;
  message: string;
  requestId?: string;
  fieldErrors?: Record<string, string[]>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = Omit<RequestInit, "body" | "credentials"> & {
  body?: unknown;
  requestId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function safeErrorBody(value: unknown): ApiErrorBody | undefined {
  if (
    !isRecord(value) ||
    typeof value.code !== "string" ||
    typeof value.message !== "string"
  ) {
    return undefined;
  }
  const body: ApiErrorBody = { code: value.code, message: value.message };
  if (typeof value.requestId === "string") body.requestId = value.requestId;
  if (isRecord(value.fieldErrors)) {
    const fields = Object.entries(value.fieldErrors).filter(
      (entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) &&
        entry[1].every((item) => typeof item === "string"),
    );
    body.fieldErrors = Object.fromEntries(fields);
  }
  return body;
}

export async function apiRequest<T>(
  path: `/api/${string}`,
  options: RequestOptions = {},
): Promise<T> {
  const { body, requestId: suppliedRequestId, ...requestOptions } = options;
  const requestId = suppliedRequestId ?? globalThis.crypto.randomUUID();
  const headers = new Headers(requestOptions.headers);
  headers.set("accept", "application/json");
  headers.set("x-request-id", requestId);
  if (body !== undefined) headers.set("content-type", "application/json");

  const requestInit: RequestInit = {
    ...requestOptions,
    credentials: "include",
    headers,
  };
  if (body !== undefined) requestInit.body = JSON.stringify(body);
  const response = await fetch(path, requestInit);
  if (response.status === 204) return undefined as T;

  const value: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const safe = safeErrorBody(value);
    throw new ApiError(
      response.status,
      safe?.code ?? "REQUEST_FAILED",
      safe?.message ?? "The request could not be completed.",
      safe?.requestId ?? response.headers.get("x-request-id") ?? requestId,
      safe?.fieldErrors,
    );
  }
  return value as T;
}
