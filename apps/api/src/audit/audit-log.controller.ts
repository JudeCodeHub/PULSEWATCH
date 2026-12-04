import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../auth/session.guard.js";
import { WorkspaceGuard } from "../workspaces/workspace.guard.js";
import {
  RequireWorkspacePermission,
  WorkspacePermission,
  WorkspacePermissionGuard,
} from "../workspaces/workspace-permission.guard.js";
// Runtime import is required for Nest metadata and injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AuditLogListQueryDto } from "./audit-log.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AuditLogService } from "./audit-log.service.js";

@ApiTags("Audit log")
@Controller("workspaces/:workspaceId/audit-logs")
@UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
@RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
export class AuditLogController {
  constructor(private readonly auditLogs: AuditLogService) {}

  @Get()
  @ApiOperation({ summary: "List workspace audit log entries" })
  list(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Query() query: AuditLogListQueryDto,
  ) {
    return this.auditLogs.list(workspaceId, query);
  }
}
