import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { ExamplesController } from "./examples.controller.js";

@Module({ controllers: [AppController, ExamplesController] })
export class AppModule {}
