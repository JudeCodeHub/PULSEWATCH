import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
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
import {
  CreateMonitorDto,
  MonitorListQueryDto,
  UpdateMonitorDto,
} from "./monitor.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { MonitorService } from "./monitor.service.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ManualMonitorTestService } from "./manual-monitor-test.service.js";

@ApiTags("Monitors")
@Controller("workspaces/:workspaceId/monitors")
export class MonitorController {
  constructor(
    private readonly monitors: MonitorService,
    private readonly manualTests: ManualMonitorTestService,
  ) {}

  @Post()
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  @ApiOperation({ summary: "Create a workspace monitor" })
  @ApiCreatedResponse({ description: "Monitor created without secret values" })
  create(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateMonitorDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Req() request: WorkspaceRequest,
  ) {
    return this.monitors.create(
      workspaceId,
      request.session!.userId,
      input,
      getOrCreateRequestId(request),
      undefined,
      idempotencyKey,
    );
  }

  @Post("test-configuration")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  @ApiOperation({ summary: "Safely test an unsaved monitor configuration" })
  testConfiguration(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateMonitorDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.manualTests.testConfiguration(
      workspaceId,
      request.session!.userId,
      input,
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

  @Post(":monitorId/test-now")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  @ApiOperation({ summary: "Run an independent manual monitor test" })
  testNow(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
  ) {
    return this.manualTests.testNow(workspaceId, monitorId);
  }

  @Patch(":monitorId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  async update(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() input: UpdateMonitorDto,
    @Req() request: WorkspaceRequest,
    @Res({ passthrough: true })
    response: { setHeader(name: string, value: string): void },
  ) {
    const monitor = await this.monitors.update(
      workspaceId,
      monitorId,
      request.session!.userId,
      parseMonitorVersion(ifMatch),
      input,
      getOrCreateRequestId(request),
    );
    response.setHeader("etag", `"${monitor.version}"`);
    return monitor;
  }

  @Post(":monitorId/pause")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  pause(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Req() request: WorkspaceRequest,
    @Res({ passthrough: true })
    response: {
      setHeader(name: string, value: string): void;
    },
  ) {
    return this.changePausedState(
      workspaceId,
      monitorId,
      true,
      ifMatch,
      request,
      response,
    );
  }

  @Post(":monitorId/resume")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  resume(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Req() request: WorkspaceRequest,
    @Res({ passthrough: true })
    response: {
      setHeader(name: string, value: string): void;
    },
  ) {
    return this.changePausedState(
      workspaceId,
      monitorId,
      false,
      ifMatch,
      request,
      response,
    );
  }

  @Delete(":monitorId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MONITORS)
  async delete(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Req() request: WorkspaceRequest,
  ): Promise<void> {
    await this.monitors.tombstone(
      workspaceId,
      monitorId,
      request.session!.userId,
      parseMonitorVersion(ifMatch),
      getOrCreateRequestId(request),
    );
  }

  private async changePausedState(
    workspaceId: string,
    monitorId: string,
    paused: boolean,
    ifMatch: string | undefined,
    request: WorkspaceRequest,
    response: { setHeader(name: string, value: string): void },
  ) {
    const monitor = await this.monitors.setPaused(
      workspaceId,
      monitorId,
      request.session!.userId,
      parseMonitorVersion(ifMatch),
      paused,
      getOrCreateRequestId(request),
    );
    response.setHeader("etag", `"${monitor.version}"`);
    return monitor;
  }
}

export function parseMonitorVersion(ifMatch: string | undefined): number {
  const match = /^"([1-9]\d*)"$/.exec(ifMatch ?? "");
  if (!match) {
    throw new BadRequestException({
      code: "IF_MATCH_REQUIRED",
      message: "A valid If-Match monitor version is required.",
    });
  }
  return Number(match[1]);
}
