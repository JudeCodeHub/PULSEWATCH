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
import { ApiCreatedResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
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
import { CreateMonitorDto, MonitorListQueryDto } from "./monitor.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { MonitorService } from "./monitor.service.js";

@ApiTags("Monitors")
@Controller("workspaces/:workspaceId/monitors")
export class MonitorController {
  constructor(private readonly monitors: MonitorService) {}

  @Post()
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  @ApiOperation({ summary: "Create a workspace monitor" })
  @ApiCreatedResponse({ description: "Monitor created without secret values" })
  create(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateMonitorDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.monitors.create(
      workspaceId,
      request.session!.userId,
      input,
      getOrCreateRequestId(request),
    );
  }

  @Get()
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.READ)
  list(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Query() query: MonitorListQueryDto,
  ) {
    return this.monitors.list(workspaceId, query);
  }

  @Get(":monitorId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.READ)
  detail(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
  ) {
    return this.monitors.detail(workspaceId, monitorId);
  }
}
