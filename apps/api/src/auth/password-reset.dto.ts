import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { normalizeEmail } from "./email.js";

export class RequestPasswordResetDto {
  @ApiProperty({ example: "owner@example.com", maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? normalizeEmail(value) : value,
  )
  @IsEmail({ allow_utf8_local_part: false, require_tld: true })
  @MaxLength(254)
  email!: string;
}

export class CompletePasswordResetDto {
  @ApiProperty({ minLength: 43, maxLength: 43, writeOnly: true })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;

  @ApiProperty({ minLength: 12, maxLength: 1024, writeOnly: true })
  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  password!: string;
}

export class PasswordResetAcceptedDto {
  @ApiProperty({ example: true })
  accepted!: true;
}

export class PasswordResetCompletedDto {
  @ApiProperty({ example: true })
  completed!: true;
}
