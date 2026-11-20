import { ApiProperty } from "@nestjs/swagger";

export class CurrentSessionDto {
  @ApiProperty({ example: true })
  authenticated!: true;

  @ApiProperty({ format: "uuid" })
  userId!: string;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;
}

export class SessionSummaryDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "date-time" })
  createdAt!: string;

  @ApiProperty({ format: "date-time" })
  expiresAt!: string;

  @ApiProperty({ format: "date-time", nullable: true })
  revokedAt!: string | null;

  @ApiProperty()
  current!: boolean;
}
