import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import {
  getOrCreateRequestId,
  REQUEST_ID_HEADER,
  type RequestWithRequestId,
} from "./request-id.js";
import type { FieldErrors } from "./validation.js";

interface ErrorResponse {
  code: string;
  message: string;
  fieldErrors?: FieldErrors;
  requestId: string;
}

interface HttpResponse {
  setHeader(name: string, value: string): void;
  status(statusCode: number): HttpResponse;
  json(body: ErrorResponse): void;
}

interface ApiExceptionPayload {
  code: string;
  message: string;
  fieldErrors?: FieldErrors;
}

const STATUS_ERRORS: Readonly<
  Record<number, { code: string; message: string }>
> = {
  [HttpStatus.BAD_REQUEST]: {
    code: "BAD_REQUEST",
    message: "The request is invalid.",
  },
  [HttpStatus.UNAUTHORIZED]: {
    code: "UNAUTHORIZED",
    message: "Authentication is required.",
  },
  [HttpStatus.FORBIDDEN]: {
    code: "FORBIDDEN",
    message: "You do not have permission to perform this action.",
  },
  [HttpStatus.NOT_FOUND]: {
    code: "NOT_FOUND",
    message: "Resource not found.",
  },
  [HttpStatus.CONFLICT]: {
    code: "CONFLICT",
    message: "The request conflicts with the current resource state.",
  },
  [HttpStatus.UNPROCESSABLE_ENTITY]: {
    code: "UNPROCESSABLE_ENTITY",
    message: "The request could not be processed.",
  },
  [HttpStatus.TOO_MANY_REQUESTS]: {
    code: "RATE_LIMITED",
    message: "Too many requests.",
  },
};

function isApiExceptionPayload(value: unknown): value is ApiExceptionPayload {
  if (!value || typeof value !== "object") return false;
  const payload = value as Record<string, unknown>;
  return (
    typeof payload.code === "string" && typeof payload.message === "string"
  );
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithRequestId>();
    const response = context.getResponse<HttpResponse>();
    const requestId = getOrCreateRequestId(request);
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const exceptionPayload =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const knownPayload = isApiExceptionPayload(exceptionPayload)
      ? exceptionPayload
      : undefined;
    const fallback = STATUS_ERRORS[status] ?? {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    };
    const body: ErrorResponse = {
      code: knownPayload?.code ?? fallback.code,
      message: knownPayload?.message ?? fallback.message,
      requestId,
    };

    if (knownPayload?.fieldErrors) body.fieldErrors = knownPayload.fieldErrors;

    response.setHeader(REQUEST_ID_HEADER, requestId);
    response.status(status).json(body);
  }
}
