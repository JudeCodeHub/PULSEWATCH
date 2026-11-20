import { ApiProperty } from "@nestjs/swagger";
import { IsString, Matches } from "class-validator";

export class VerifyEmailDto {
  @ApiProperty({
    description: "Opaque email verification token",
    minLength: 43,
    maxLength: 43,
    writeOnly: true,
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;
}

export class VerifiedEmailDto {
  @ApiProperty({ example: true })
  verified!: true;
}
