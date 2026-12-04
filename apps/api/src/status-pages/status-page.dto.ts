import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

const STATUS_PAGE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export function normalizeStatusPageText(value: unknown): unknown {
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

function normalizeSlug(value: unknown): unknown {
  return typeof value === "string" ? value.trim().toLowerCase() : value;
}

export class CreateStatusPageDto {
  @ApiProperty({ example: "acme-status", maxLength: 63 })
  @Transform(({ value }: { value: unknown }) => normalizeSlug(value))
  @IsString()
  @MinLength(1)
  @MaxLength(63)
  @Matches(STATUS_PAGE_SLUG)
  slug!: string;

  @ApiProperty({ maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => normalizeStatusPageText(value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  title!: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(({ value }: { value: unknown }) => normalizeStatusPageText(value))
  @IsString()
  @MaxLength(2000)
  description!: string;
}

export class UpdateStatusPageDto {
  @ApiPropertyOptional({ example: "acme-status", maxLength: 63 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeSlug(value))
  @IsString()
  @MinLength(1)
  @MaxLength(63)
  @Matches(STATUS_PAGE_SLUG)
  slug?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeStatusPageText(value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeStatusPageText(value))
  @IsString()
  @MaxLength(2000)
  description?: string;
}
