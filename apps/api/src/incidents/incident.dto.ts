import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from "class-validator";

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
