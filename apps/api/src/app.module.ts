import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { ExamplesController } from "./examples.controller.js";
import { AuthModule } from "./auth/auth.module.js";
import { RequestThrottleService } from "./common/request-throttle.service.js";

@Module({
  imports: [AuthModule],
  controllers: [AppController, ExamplesController],
  providers: [RequestThrottleService],
})
export class AppModule {}
