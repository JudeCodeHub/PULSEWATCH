import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { ApiErrorResponseDto } from "../common/api-error.dto.js";
import { RegisteredAccountDto } from "./registration.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RegisterAccountDto } from "./registration.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RegistrationService } from "./registration.service.js";
import { VerifiedEmailDto } from "./email-verification.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { VerifyEmailDto } from "./email-verification.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { EmailVerificationService } from "./email-verification.service.js";
import { LoggedInDto } from "./login.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { LoginDto } from "./login.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { LoginService } from "./login.service.js";
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from "./login.service.js";

interface CookieResponse {
  cookie(name: string, value: string, options: object): void;
}

@ApiTags("Accounts")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly emailVerification: EmailVerificationService,
    private readonly loginService: LoginService,
  ) {}

  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Create an unverified account" })
  @ApiCreatedResponse({ type: RegisteredAccountDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorResponseDto })
  register(@Body() input: RegisterAccountDto): Promise<RegisteredAccountDto> {
    return this.registration.register(input.email, input.password);
  }

  @Post("verify-email")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Verify an account email address" })
  @ApiOkResponse({ type: VerifiedEmailDto })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorResponseDto })
  verifyEmail(@Body() input: VerifyEmailDto): Promise<VerifiedEmailDto> {
    return this.emailVerification.verify(input.token);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Create a server-side session" })
  @ApiOkResponse({ type: LoggedInDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorResponseDto })
  async login(
    @Body() input: LoginDto,
    @Res({ passthrough: true }) response: CookieResponse,
  ): Promise<LoggedInDto> {
    const session = await this.loginService.login(input.email, input.password);
    response.cookie(SESSION_COOKIE_NAME, session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_MS,
    });
    return { authenticated: true, expiresAt: session.expiresAt.toISOString() };
  }
}
