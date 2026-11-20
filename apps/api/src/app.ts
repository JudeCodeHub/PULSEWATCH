import "reflect-metadata";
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

export interface CreateAppOptions {
  logger?: StructuredLogger;
}

export async function createApp(options: CreateAppOptions = {}) {
  const logger = options.logger ?? new StructuredLogger();
  const app = await NestFactory.create(AppModule, { logger });
  app.use(requestIdMiddleware);
  app.use(app.get(RequestThrottleService).middleware());
  app.use(createCsrfOriginMiddleware(configuredWebOrigin()));
  app.use(createRequestLoggingMiddleware(logger));
  app.useGlobalPipes(createApiValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix(API_PREFIX);
  configureOpenApi(app);
  return app;
}
