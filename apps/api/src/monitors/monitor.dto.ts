import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { IsMonitorUrl, IsOrderedStatusRange } from "./monitor-validation.js";
import { IsOutboundHeaderSet } from "./header-policy.js";

export class AcceptedStatusRangeDto {
  @ApiProperty({ minimum: 100, maximum: 599 })
  @IsInt()
  @Min(100)
  @Max(599)
  from!: number;

  @ApiProperty({ minimum: 100, maximum: 599 })
  @IsInt()
  @Min(100)
  @Max(599)
  @IsOrderedStatusRange()
  to!: number;
}

export class MonitorAssertionsDto {
  @ApiProperty({ type: [AcceptedStatusRangeDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AcceptedStatusRangeDto)
  acceptedStatusRanges: AcceptedStatusRangeDto[] = [
    Object.assign(new AcceptedStatusRangeDto(), { from: 200, to: 299 }),
  ];
}

export class CreateMonitorDto {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ maxLength: 2048, example: "https://api.example.com/health" })
  @IsString()
  @MaxLength(2048)
  @IsMonitorUrl()
  url!: string;

  @ApiPropertyOptional({ enum: ["GET", "HEAD"], default: "GET" })
  @IsIn(["GET", "HEAD"])
  method: "GET" | "HEAD" = "GET";

  @ApiProperty({ enum: [60, 300, 900] })
  @IsInt()
  @IsIn([60, 300, 900])
  intervalSeconds!: 60 | 300 | 900;

  @ApiPropertyOptional({ minimum: 1000, maximum: 15000, default: 10000 })
  @IsInt()
  @Min(1000)
  @Max(15000)
  timeoutMs = 10_000;

  @ApiPropertyOptional({ type: MonitorAssertionsDto })
  @ValidateNested()
  @Type(() => MonitorAssertionsDto)
  assertions: MonitorAssertionsDto = new MonitorAssertionsDto();

  @ApiPropertyOptional({ minimum: 1, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxLatencyMs?: number;

  @ApiPropertyOptional({ minimum: 2, maximum: 5, default: 3 })
  @IsInt()
  @Min(2)
  @Max(5)
  failureThreshold = 3;

  @ApiPropertyOptional({ minimum: 1, maximum: 3, default: 2 })
  @IsInt()
  @Min(1)
  @Max(3)
  recoveryThreshold = 2;

  @ApiPropertyOptional({ type: [String], default: [] })
  @IsArray()
  @IsString({ each: true })
  tags: string[] = [];

  @ApiPropertyOptional({
    type: "object",
    additionalProperties: { type: "string" },
  })
  @IsOptional()
  @IsObject()
  @IsOutboundHeaderSet()
  headers?: Record<string, string>;

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  enabled = true;
}

const MONITOR_HEALTH_VALUES = [
  "PENDING",
  "HEALTHY",
  "SUSPECTED_FAILURE",
  "DOWN",
  "RECOVERING",
  "UNKNOWN",
  "PAUSED",
] as const;

export class MonitorListQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ type: [String], description: "Comma-separated tags" })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string"
      ? value
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean)
      : value,
  )
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: MONITOR_HEALTH_VALUES })
  @IsOptional()
  @IsIn(MONITOR_HEALTH_VALUES)
  health?: (typeof MONITOR_HEALTH_VALUES)[number];

  @ApiPropertyOptional({ enum: ["name", "createdAt", "updatedAt", "health"] })
  @IsIn(["name", "createdAt", "updatedAt", "health"])
  sort: "name" | "createdAt" | "updatedAt" | "health" = "name";

  @ApiPropertyOptional({ enum: ["asc", "desc"], default: "asc" })
  @IsIn(["asc", "desc"])
  direction: "asc" | "desc" = "asc";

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

export class UpdateMonitorDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @IsMonitorUrl()
  url?: string;

  @IsOptional()
  @IsIn(["GET", "HEAD"])
  method?: "GET" | "HEAD";

  @IsOptional()
  @IsInt()
  @IsIn([60, 300, 900])
  intervalSeconds?: 60 | 300 | 900;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(15000)
  timeoutMs?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => MonitorAssertionsDto)
  assertions?: MonitorAssertionsDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxLatencyMs?: number | null;

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(5)
  failureThreshold?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3)
  recoveryThreshold?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({
    type: "object",
    nullable: true,
    description:
      "Omit to preserve headers, provide an object to replace, or null to remove",
    additionalProperties: { type: "string" },
  })
  @IsOptional()
  @IsObject()
  @IsOutboundHeaderSet()
  headers?: Record<string, string> | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
