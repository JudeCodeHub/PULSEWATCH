import "reflect-metadata";
import { RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { API_PREFIX } from "@pulsewatch/config";
import { AppModule } from "./app.module.js";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { requestIdMiddleware } from "./common/request-id.js";
import { createApiValidationPipe } from "./common/validation.js";
import { configureOpenApi } from "./common/openapi.js";
import { createRequestLoggingMiddleware } from "./common/request-logging.js";
import { StructuredLogger } from "./common/structured-logger.js";
import { RequestThrottleService } from "./common/request-throttle.service.js";
import {
  configuredWebOrigin,
  createCsrfOriginMiddleware,
} from "./common/csrf-origin.js";
import { createRouteMetricsMiddleware } from "./health/route-metrics.middleware.js";
import { RouteMetricsService } from "./health/route-metrics.service.js";

export interface CreateAppOptions {
  logger?: StructuredLogger;
}

const HEALTH_CHECK_PATHS = new Set(["/health/live", "/health/ready"]);

export async function createApp(options: CreateAppOptions = {}) {
  const logger = options.logger ?? new StructuredLogger();
  const app = await NestFactory.create(AppModule, {
    logger,
    // SSE connections (WorkspaceUpdateController) disable the socket's idle
    // timeout and enable keep-alive, so a plain http.Server#close() would
    // hang on shutdown waiting for them to end on their own. Force-closing
    // sockets on `app.close()` is the documented fix; new requests received
    // during that short window get a fast 503 instead of being accepted and
    // then abruptly cut off.
    forceCloseConnections: true,
    return503OnClosing: true,
  });
  app.use(requestIdMiddleware);
  app.use(createRouteMetricsMiddleware(app.get(RouteMetricsService)));
  const throttle = app.get(RequestThrottleService).middleware();
  app.use(
    (
      request: Parameters<typeof throttle>[0] & { path: string },
      response: Parameters<typeof throttle>[1],
      next: () => void,
    ) =>
      HEALTH_CHECK_PATHS.has(request.path)
        ? next()
        : throttle(request, response, next),
  );
  app.use(createCsrfOriginMiddleware(configuredWebOrigin()));
  app.use(createRequestLoggingMiddleware(logger));
  app.useGlobalPipes(createApiValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix(API_PREFIX, {
    exclude: [
      { path: "health/live", method: RequestMethod.GET },
      { path: "health/ready", method: RequestMethod.GET },
      { path: "metrics", method: RequestMethod.GET },
    ],
  });
  configureOpenApi(app);
  return app;
}
