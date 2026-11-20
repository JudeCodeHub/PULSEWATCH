import { Body, Controller, HttpCode, HttpStatus, Post } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiOkResponse,
  ApiTags,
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

@ApiTags("Accounts")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly emailVerification: EmailVerificationService,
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
}
