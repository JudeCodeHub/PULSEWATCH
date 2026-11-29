import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Matches,
} from "class-validator";

export const METRICS_WINDOWS = ["24h", "7d", "30d"] as const;
export type MetricsWindow = (typeof METRICS_WINDOWS)[number];
const UTC_HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00(?:\.000)?Z$/u;

export class MetricsQueryDto {
  @ApiPropertyOptional({ enum: METRICS_WINDOWS, default: "24h" })
  @IsIn(METRICS_WINDOWS)
  window: MetricsWindow = "24h";
}

export class CheckHistoryQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;

  @ApiPropertyOptional({ description: "Opaque check-history page cursor" })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  cursor?: string;
}

export class HistoricalMetricsQueryDto {
  @ApiPropertyOptional({ example: "2026-01-01T00:00:00.000Z" })
  @IsString()
  @Matches(UTC_HOUR)
  from!: string;

  @ApiPropertyOptional({ example: "2026-02-01T00:00:00.000Z" })
  @IsString()
  @Matches(UTC_HOUR)
  to!: string;

  @ApiPropertyOptional({ enum: ["1h"], default: "1h" })
  @IsIn(["1h"])
  bucket = "1h" as const;
}
