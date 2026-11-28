import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { getOrCreateRequestId } from "../common/request-id.js";
import { SessionGuard } from "../auth/session.guard.js";
import {
  WorkspaceGuard,
  type WorkspaceRequest,
} from "../workspaces/workspace.guard.js";
import {
  RequireWorkspacePermission,
  WorkspacePermission,
  WorkspacePermissionGuard,
} from "../workspaces/workspace-permission.guard.js";
// Runtime imports are required for Nest metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CreateMaintenanceWindowDto,
  MaintenanceListQueryDto,
} from "./maintenance.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { MaintenanceService } from "./maintenance.service.js";

@ApiTags("Maintenance")
@Controller("workspaces/:workspaceId/maintenance-windows")
@UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Post()
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Create a maintenance window" })
  create(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateMaintenanceWindowDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.maintenance.create(
      workspaceId,
      request.session!.userId,
      input,
      getOrCreateRequestId(request),
    );
  }

  @Get()
  @RequireWorkspacePermission(WorkspacePermission.READ)
  @ApiOperation({ summary: "List workspace maintenance windows" })
  list(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Query() query: MaintenanceListQueryDto,
  ) {
    return this.maintenance.list(workspaceId, query);
  }
}
