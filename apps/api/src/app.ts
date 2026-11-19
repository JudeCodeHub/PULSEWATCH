import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { API_PREFIX } from "@pulsewatch/config";
import { AppModule } from "./app.module.js";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { requestIdMiddleware } from "./common/request-id.js";
import { createApiValidationPipe } from "./common/validation.js";
import { configureOpenApi } from "./common/openapi.js";

export async function createApp() {
  const app = await NestFactory.create(AppModule);
  app.use(requestIdMiddleware);
  app.useGlobalPipes(createApiValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix(API_PREFIX);
  configureOpenApi(app);
  return app;
}
