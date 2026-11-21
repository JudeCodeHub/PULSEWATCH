import { ApiProperty } from "@nestjs/swagger";
import { IsEnum, IsUUID } from "class-validator";
import { WorkspaceRole } from "@pulsewatch/database";

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: ["ADMIN", "MEMBER", "VIEWER"] })
  @IsEnum({
    ADMIN: WorkspaceRole.ADMIN,
    MEMBER: WorkspaceRole.MEMBER,
    VIEWER: WorkspaceRole.VIEWER,
  })
  role!: "ADMIN" | "MEMBER" | "VIEWER";
}

export class TransferOwnershipDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  userId!: string;
}
