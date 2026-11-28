import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";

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

export class CreateWebhookDestinationDto {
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
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  url!: string;
}

export class VerifyEmailDestinationDto {
  @ApiProperty({ description: "Opaque destination verification token" })
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token!: string;
}

export class UpdateAlertDestinationDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class ReplaceAlertSubscriptionsDto {
  @IsBoolean()
  allMonitors!: boolean;

  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID("4", { each: true })
  monitorIds!: string[];

  @IsBoolean()
  incidentOpened!: boolean;

  @IsBoolean()
  incidentResolved!: boolean;
}
