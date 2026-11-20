import { ApiProperty } from "@nestjs/swagger";

export class CurrentSessionDto {
  @ApiProperty({ example: true })
  authenticated!: true;

  @ApiProperty({ format: "uuid" })
  userId!: string;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}
