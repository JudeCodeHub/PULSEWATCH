import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { API_PREFIX } from "@pulsewatch/config";
import { AppModule } from "./app.module.js";

export async function createApp() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix(API_PREFIX);
  return app;
}
