import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { ExamplesController } from "./examples.controller.js";
import { AuthModule } from "./auth/auth.module.js";

@Module({
  imports: [AuthModule],
  controllers: [AppController, ExamplesController],
})
export class AppModule {}
