import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { ApiErrorResponseDto } from "../common/api-error.dto.js";
import { getOrCreateRequestId } from "../common/request-id.js";
import { SessionGuard } from "../auth/session.guard.js";
import type { SessionRequest } from "../auth/session.service.js";
import { WorkspaceDetailsDto, WorkspaceDto } from "./workspace.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CreateWorkspaceDto,
  UpdateWorkspaceSettingsDto,
} from "./workspace.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkspaceService } from "./workspace.service.js";
import { WorkspaceGuard, type WorkspaceRequest } from "./workspace.guard.js";
import {
  RequireWorkspacePermission,
  WorkspacePermission,
  WorkspacePermissionGuard,
} from "./workspace-permission.guard.js";

@ApiTags("Workspaces")
@Controller("workspaces")
export class WorkspaceController {
  constructor(private readonly workspaces: WorkspaceService) {}

  @Post()
  @UseGuards(SessionGuard)
  @ApiOperation({
    summary: "Create a workspace with the current user as owner",
  })
  @ApiCreatedResponse({ type: WorkspaceDto })
  async create(
    @Body() input: CreateWorkspaceDto,
    @Req() request: SessionRequest,
  ): Promise<WorkspaceDto> {
    const workspace = await this.workspaces.create(
      request.session!.userId,
      input.name,
      input.timezone,
      getOrCreateRequestId(request),
    );
    return {
      ...workspace,
      role: "OWNER",
      createdAt: workspace.createdAt.toISOString(),
    };
  }

  @Get(":workspaceId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.READ)
  @ApiOperation({ summary: "Read a workspace available to the current user" })
  @ApiOkResponse({ type: WorkspaceDetailsDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  get(
    @Param("workspaceId", new ParseUUIDPipe()) _workspaceId: string,
    @Req() request: WorkspaceRequest,
  ): WorkspaceDetailsDto {
    const access = request.workspaceAccess!;
    return {
      ...access.workspace,
      role: access.role,
      createdAt: access.workspace.createdAt.toISOString(),
    };
  }

  @Patch(":workspaceId/settings")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Update workspace display timezone" })
  @ApiOkResponse({ type: WorkspaceDetailsDto })
  async updateSettings(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: UpdateWorkspaceSettingsDto,
    @Req() request: WorkspaceRequest,
  ): Promise<WorkspaceDetailsDto> {
    const workspace = await this.workspaces.updateSettings(
      workspaceId,
      request.session!.userId,
      input.timezone,
      getOrCreateRequestId(request),
    );
    return {
      ...workspace,
      role: request.workspaceAccess!.role,
      createdAt: workspace.createdAt.toISOString(),
    };
  }
}
