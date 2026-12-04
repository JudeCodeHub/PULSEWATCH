import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export function sanitizeIncidentText(value: unknown): unknown {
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

export class IncidentListQueryDto {
  @ApiPropertyOptional({ enum: ["active", "resolved"] })
  @IsOptional()
  @IsIn(["active", "resolved"])
  status?: "active" | "resolved";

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

export class IncidentDetailQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  checksLimit = 50;

  @ApiPropertyOptional({ format: "uuid" })
  @IsOptional()
  @IsUUID()
  checksCursor?: string;
}

export class CreateIncidentUpdateDto {
  @Transform(({ value }: { value: unknown }) => sanitizeIncidentText(value))
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text!: string;
}

export class PublishIncidentUpdateDto {
  @Transform(({ value }: { value: unknown }) => sanitizeIncidentText(value))
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text!: string;
}
