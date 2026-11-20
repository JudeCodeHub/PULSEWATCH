import { Module } from "@nestjs/common";
import { DatabaseService } from "../database/database.service.js";
import { AccountTokenService } from "./account-token.service.js";
import { AuthController } from "./auth.controller.js";
import { EmailVerificationService } from "./email-verification.service.js";
import { PasswordHasher } from "./password-hasher.js";
import { LoginService } from "./login.service.js";
import { RegistrationService } from "./registration.service.js";
import { SessionGuard } from "./session.guard.js";
import { SessionService } from "./session.service.js";
import { PasswordResetService } from "./password-reset.service.js";

@Module({
  controllers: [AuthController],
  providers: [
    AccountTokenService,
    DatabaseService,
    EmailVerificationService,
    LoginService,
    PasswordHasher,
    PasswordResetService,
    RegistrationService,
    SessionGuard,
    SessionService,
  ],
  exports: [AccountTokenService, PasswordHasher],
})
export class AuthModule {}
