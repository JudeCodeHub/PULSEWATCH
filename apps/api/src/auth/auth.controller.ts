import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiAcceptedResponse,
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
import { CurrentSessionDto, SessionSummaryDto } from "./session.dto.js";
import { SessionGuard } from "./session.guard.js";
import type { SessionRequest } from "./session.service.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { SessionService } from "./session.service.js";
import {
  PasswordResetAcceptedDto,
  PasswordResetCompletedDto,
} from "./password-reset.dto.js";
// Nest needs these value imports for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CompletePasswordResetDto,
  RequestPasswordResetDto,
} from "./password-reset.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordResetService } from "./password-reset.service.js";

interface CookieResponse {
  cookie(name: string, value: string, options: object): void;
  clearCookie(name: string, options: object): void;
}

@ApiTags("Accounts")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly emailVerification: EmailVerificationService,
    private readonly loginService: LoginService,
    private readonly sessions: SessionService,
    private readonly passwordReset: PasswordResetService,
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

  @Get("session")
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: "Read the current authenticated session" })
  @ApiOkResponse({ type: CurrentSessionDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  currentSession(@Req() request: SessionRequest): CurrentSessionDto {
    const session = request.session!;
    return {
      authenticated: true,
      userId: session.userId,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  @Get("sessions")
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: "List the current user's sessions" })
  @ApiOkResponse({ type: [SessionSummaryDto] })
  async listSessions(
    @Req() request: SessionRequest,
  ): Promise<SessionSummaryDto[]> {
    const current = request.session!;
    const sessions = await this.sessions.list(current.userId, current.id);
    return sessions.map((session) => ({
      id: session.id,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      revokedAt: session.revokedAt?.toISOString() ?? null,
      current: session.current,
    }));
  }

  @Delete("sessions/:sessionId")
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Revoke one of the current user's sessions" })
  async revokeSession(
    @Param("sessionId", new ParseUUIDPipe()) sessionId: string,
    @Req() request: SessionRequest,
    @Res({ passthrough: true }) response: CookieResponse,
  ): Promise<void> {
    const current = request.session!;
    await this.sessions.revoke(current.userId, sessionId);
    if (sessionId === current.id) {
      response.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
      });
    }
  }

  @Post("logout")
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Revoke the current session" })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async logout(
    @Req() request: SessionRequest,
    @Res({ passthrough: true }) response: CookieResponse,
  ): Promise<void> {
    await this.sessions.logout(request.session!.id);
    response.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
  }

  @Post("password-reset/request")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Request a password reset" })
  @ApiAcceptedResponse({ type: PasswordResetAcceptedDto })
  requestPasswordReset(
    @Body() input: RequestPasswordResetDto,
  ): Promise<PasswordResetAcceptedDto> {
    return this.passwordReset.request(input.email);
  }

  @Post("password-reset/complete")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Complete a password reset" })
  @ApiOkResponse({ type: PasswordResetCompletedDto })
  @ApiBadRequestResponse({ type: ApiErrorResponseDto })
  completePasswordReset(
    @Body() input: CompletePasswordResetDto,
  ): Promise<PasswordResetCompletedDto> {
    return this.passwordReset.complete(input.token, input.password);
  }
}
