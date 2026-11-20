import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEmail, IsString, MaxLength } from "class-validator";
import { normalizeEmail } from "./email.js";

export class LoginDto {
  @ApiProperty({ example: "owner@example.com", maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? normalizeEmail(value) : value,
  )
  @IsEmail({ allow_utf8_local_part: false, require_tld: true })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ maxLength: 1024, writeOnly: true })
  @IsString()
  @MaxLength(1024)
  password!: string;
}

export class LoggedInDto {
  @ApiProperty({ example: true })
  authenticated!: true;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}
