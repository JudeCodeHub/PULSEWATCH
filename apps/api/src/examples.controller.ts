import {
  Controller,
  Get,
  Query,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { ApiErrorResponseDto } from "./common/api-error.dto.js";

const CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/;
const CURSOR_VERSION = 1;

const SAMPLE_ITEMS = Object.freeze(
  Array.from({ length: 6 }, (_, index) => ({
    id: `item-${String(index + 1).padStart(3, "0")}`,
    name: `Example item ${index + 1}`,
  })),
);

class ExampleItemsQueryDto {
  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;

  @ApiPropertyOptional({
    description: "Opaque cursor returned by this endpoint.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(CURSOR_PATTERN)
  cursor?: string;
}

class ExampleItemDto {
  @ApiProperty({ example: "item-001" })
  id!: string;

  @ApiProperty({ example: "Example item 1" })
  name!: string;
}

class PageInfoDto {
  @ApiPropertyOptional({
    nullable: true,
    description: "Pass this opaque cursor to retrieve the following page.",
  })
  nextCursor!: string | null;
}

class ExampleItemsPageDto {
  @ApiProperty({ type: [ExampleItemDto] })
  items!: ExampleItemDto[];

  @ApiProperty({ type: PageInfoDto })
  pageInfo!: PageInfoDto;
}

function encodeCursor(after: string): string {
  return Buffer.from(
    JSON.stringify({ version: CURSOR_VERSION, after }),
    "utf8",
  ).toString("base64url");
}

function decodeCursor(cursor: string): string {
  try {
    const value = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as Record<string, unknown>;
    if (
      value.version !== CURSOR_VERSION ||
      typeof value.after !== "string" ||
      encodeCursor(value.after) !== cursor
    ) {
      throw new Error("Invalid cursor payload.");
    }
    return value.after;
  } catch {
    throw new UnprocessableEntityException({
      code: "INVALID_CURSOR",
      message: "The pagination cursor is invalid.",
      fieldErrors: { cursor: ["is invalid"] },
    });
  }
}

@ApiTags("Examples")
@Controller("examples")
export class ExamplesController {
  @Get("items")
  @ApiOperation({
    summary: "Demonstrate deterministic cursor pagination",
    description:
      "Returns stable example records for exercising the shared pagination contract. It does not represent monitoring data.",
  })
  @ApiOkResponse({ type: ExampleItemsPageDto })
  @ApiUnprocessableEntityResponse({ type: ApiErrorResponseDto })
  listItems(@Query() query: ExampleItemsQueryDto): ExampleItemsPageDto {
    const after = query.cursor ? decodeCursor(query.cursor) : undefined;
    const startIndex = after
      ? SAMPLE_ITEMS.findIndex((item) => item.id === after) + 1
      : 0;

    if (after && startIndex === 0) {
      throw new UnprocessableEntityException({
        code: "INVALID_CURSOR",
        message: "The pagination cursor is invalid.",
        fieldErrors: { cursor: ["is invalid"] },
      });
    }

    const items = SAMPLE_ITEMS.slice(startIndex, startIndex + query.limit);
    const lastItem = items.at(-1);
    const hasMore = startIndex + items.length < SAMPLE_ITEMS.length;

    return {
      items: items.map((item) => ({ ...item })),
      pageInfo: {
        nextCursor: hasMore && lastItem ? encodeCursor(lastItem.id) : null,
      },
    };
  }
}
