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
import { AuthThrottleService } from "./auth-throttle.service.js";
import { RequestThrottleService } from "../common/request-throttle.service.js";
import { ReauthenticationService } from "./reauthentication.service.js";
import { RecentReauthenticationGuard } from "./recent-reauthentication.guard.js";

@Module({
  controllers: [AuthController],
  providers: [
    AccountTokenService,
    AuthThrottleService,
    DatabaseService,
    EmailVerificationService,
    LoginService,
    PasswordHasher,
    PasswordResetService,
    RegistrationService,
    RequestThrottleService,
    ReauthenticationService,
    RecentReauthenticationGuard,
    SessionGuard,
    SessionService,
    RecentReauthenticationGuard,
  ],
  exports: [
    AccountTokenService,
    DatabaseService,
    PasswordHasher,
    RequestThrottleService,
    SessionGuard,
    SessionService,
  ],
})
export class AuthModule {}
