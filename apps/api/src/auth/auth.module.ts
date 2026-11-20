import { Module } from "@nestjs/common";
import { DatabaseService } from "../database/database.service.js";
import { AccountTokenService } from "./account-token.service.js";
import { AuthController } from "./auth.controller.js";
import { PasswordHasher } from "./password-hasher.js";
import { RegistrationService } from "./registration.service.js";

@Module({
  controllers: [AuthController],
  providers: [
    AccountTokenService,
    DatabaseService,
    PasswordHasher,
    RegistrationService,
  ],
  exports: [AccountTokenService, PasswordHasher],
})
export class AuthModule {}
