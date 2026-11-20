import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import { normalizeEmail } from "./email.js";

export class RegisterAccountDto {
  @ApiProperty({ example: "owner@example.com", maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? normalizeEmail(value) : value,
  )
  @IsEmail({ allow_utf8_local_part: false, require_tld: true })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 12, maxLength: 1024, writeOnly: true })
  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  password!: string;
}

export class RegisteredAccountDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "owner@example.com" })
  email!: string;

  @ApiProperty({ example: false })
  verified!: boolean;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}
