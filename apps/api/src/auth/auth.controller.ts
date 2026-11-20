import { Body, Controller, HttpCode, HttpStatus, Post } from "@nestjs/common";
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { ApiErrorResponseDto } from "../common/api-error.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RegisterAccountDto } from "./registration.dto.js";
import type { RegisteredAccountDto } from "./registration.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RegistrationService } from "./registration.service.js";

@ApiTags("Accounts")
@Controller("auth")
export class AuthController {
  constructor(private readonly registration: RegistrationService) {}

  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Create an unverified account" })
  @ApiCreatedResponse({ type: RegisteredAccountDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorResponseDto })
  register(@Body() input: RegisterAccountDto): Promise<RegisteredAccountDto> {
    return this.registration.register(input.email, input.password);
  }
}
