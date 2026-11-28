import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";

export class CreateEmailDestinationDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class VerifyEmailDestinationDto {
  @ApiProperty({ description: "Opaque destination verification token" })
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token!: string;
}
