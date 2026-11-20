import { Module } from "@nestjs/common";
import { DatabaseService } from "../database/database.service.js";
import { AuthController } from "./auth.controller.js";
import { PasswordHasher } from "./password-hasher.js";
import { RegistrationService } from "./registration.service.js";

@Module({
  controllers: [AuthController],
  providers: [DatabaseService, PasswordHasher, RegistrationService],
  exports: [PasswordHasher],
})
export class AuthModule {}
