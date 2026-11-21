import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";

export class CreateWorkspaceDto {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: "UTC", default: "UTC", maxLength: 64 })
  @IsString()
  @MaxLength(64)
  timezone = "UTC";
}

export class UpdateWorkspaceSettingsDto {
  @ApiProperty({ example: "Asia/Colombo", maxLength: 64 })
  @IsString()
  @MaxLength(64)
  timezone!: string;
}

export class DeleteWorkspaceDto {
  @ApiProperty({ description: "Exact workspace name confirmation" })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  confirmationName!: string;
}

export class WorkspaceDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: "UTC" })
  timezone!: string;

  @ApiProperty({ example: "OWNER" })
  role!: "OWNER";

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}

export class WorkspaceDetailsDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: "UTC" })
  timezone!: string;

  @ApiProperty({ enum: ["OWNER", "ADMIN", "MEMBER", "VIEWER"] })
  role!: "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";

  @ApiProperty({ format: "date-time" })
  createdAt!: string;
}
