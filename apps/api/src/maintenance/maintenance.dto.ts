import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export function normalizeMaintenanceText(value: unknown): unknown {
  return typeof value === "string"
    ? Array.from(value.replaceAll("\r\n", "\n").replaceAll("\r", "\n"))
        .filter((character) => {
          const code = character.codePointAt(0) ?? 0;
          return code === 9 || code === 10 || (code >= 32 && code !== 127);
        })
        .join("")
        .trim()
    : value;
}

const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u;

export class CreateMaintenanceWindowDto {
  @ApiProperty({ maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => normalizeMaintenanceText(value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  title!: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(({ value }: { value: unknown }) => normalizeMaintenanceText(value))
  @IsString()
  @MaxLength(2000)
  description!: string;

  @ApiProperty({ example: "2026-12-01T01:00:00.000Z" })
  @IsString()
  @Matches(UTC_INSTANT)
  startsAt!: string;

  @ApiProperty({ example: "2026-12-01T02:00:00.000Z" })
  @IsString()
  @Matches(UTC_INSTANT)
  endsAt!: string;

  @ApiProperty({ type: [String], minItems: 1, maxItems: 50 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  monitorIds!: string[];
}

export class MaintenanceListQueryDto {
  @ApiPropertyOptional({ format: "uuid" })
  @IsOptional()
  @IsUUID()
  monitorId?: string;

  @ApiPropertyOptional({
    description: "Return windows ending after this UTC instant",
  })
  @IsOptional()
  @IsString()
  @Matches(UTC_INSTANT)
  from?: string;

  @ApiPropertyOptional({
    description: "Return windows starting before this UTC instant",
  })
  @IsOptional()
  @IsString()
  @Matches(UTC_INSTANT)
  to?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;

  @ApiPropertyOptional({ format: "uuid" })
  @IsOptional()
  @IsUUID()
  cursor?: string;
}

export class UpdateMaintenanceWindowDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeMaintenanceText(value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  title?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeMaintenanceText(value))
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @Matches(UTC_INSTANT)
  startsAt?: string;

  @IsOptional()
  @IsString()
  @Matches(UTC_INSTANT)
  endsAt?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  monitorIds?: string[];
}
