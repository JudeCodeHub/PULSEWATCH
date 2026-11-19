import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";

export async function createApp() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api/v1");
  return app;
}
