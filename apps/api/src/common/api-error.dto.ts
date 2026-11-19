import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class ApiErrorResponseDto {
  @ApiProperty({ example: "VALIDATION_FAILED" })
  code!: string;

  @ApiProperty({ example: "Request validation failed." })
  message!: string;

  @ApiPropertyOptional({
    type: "object",
    additionalProperties: {
      type: "array",
      items: { type: "string" },
    },
    example: { limit: ["must not be greater than 100"] },
  })
  fieldErrors?: Record<string, string[]>;

  @ApiProperty({
    example: "550e8400-e29b-41d4-a716-446655440000",
    description: "Request correlation identifier.",
  })
  requestId!: string;
}
