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
} from "class-validator";

export const METRICS_WINDOWS = ["24h", "7d", "30d"] as const;
export type MetricsWindow = (typeof METRICS_WINDOWS)[number];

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
