import { Module } from "@nestjs/common";
import { AppController } from "./app.controller.js";
import { ExamplesController } from "./examples.controller.js";
import { PasswordHasher } from "./auth/password-hasher.js";

@Module({
  controllers: [AppController, ExamplesController],
  providers: [PasswordHasher],
  exports: [PasswordHasher],
})
export class AppModule {}
