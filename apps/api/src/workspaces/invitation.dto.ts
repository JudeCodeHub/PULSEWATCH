import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEmail, IsEnum, MaxLength } from "class-validator";
import { InvitationRole } from "@pulsewatch/database";
import { normalizeEmail } from "../auth/email.js";

export class CreateInvitationDto {
  @ApiProperty({ example: "member@example.com", maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? normalizeEmail(value) : value,
  )
  @IsEmail({ allow_utf8_local_part: false, require_tld: true })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ enum: InvitationRole })
  @IsEnum(InvitationRole)
  role!: InvitationRole;
}

export class InvitationDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ writeOnly: true, description: "Returned only when issued" })
  token!: string;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}
