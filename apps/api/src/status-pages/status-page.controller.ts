import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../auth/session.guard.js";
import { getOrCreateRequestId } from "../common/request-id.js";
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
  CreateStatusPageDto,
  ReplaceStatusComponentsDto,
  UpdateStatusPageDto,
} from "./status-page.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { StatusPageService } from "./status-page.service.js";

@ApiTags("Status pages")
@Controller("workspaces/:workspaceId/status-pages")
@UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
export class StatusPageController {
  constructor(private readonly statusPages: StatusPageService) {}

  @Post()
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Create a status page" })
  create(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateStatusPageDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.statusPages.create(
      workspaceId,
      request.session!.userId,
      input,
      getOrCreateRequestId(request),
    );
  }

  @Get()
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "List status pages" })
  list(@Param("workspaceId", new ParseUUIDPipe()) workspaceId: string) {
    return this.statusPages.list(workspaceId);
  }

  @Delete(":pageId")
  @HttpCode(204)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Delete a status page" })
  remove(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Req() request: WorkspaceRequest,
  ) {
    return this.statusPages.remove(
      workspaceId,
      pageId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
  }

  @Patch(":pageId")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Edit a status page" })
  update(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() input: UpdateStatusPageDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.statusPages.update(
      workspaceId,
      pageId,
      request.session!.userId,
      parseStatusPageVersion(ifMatch),
      input,
      getOrCreateRequestId(request),
    );
  }

  @Put(":pageId/components")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Replace ordered status page components" })
  replaceComponents(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() input: ReplaceStatusComponentsDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.statusPages.replaceComponents(
      workspaceId,
      pageId,
      request.session!.userId,
      parseStatusPageVersion(ifMatch),
      input,
      getOrCreateRequestId(request),
    );
  }

  @Get(":pageId/preview")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Preview the exact public status page content" })
  preview(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
  ) {
    return this.statusPages.preview(workspaceId, pageId);
  }

  @Post(":pageId/publish")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Publish a status page" })
  publish(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Req() request: WorkspaceRequest,
  ) {
    return this.statusPages.publish(
      workspaceId,
      pageId,
      request.session!.userId,
      parseStatusPageVersion(ifMatch),
      getOrCreateRequestId(request),
    );
  }

  @Post(":pageId/unpublish")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Unpublish a status page" })
  unpublish(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("pageId", new ParseUUIDPipe()) pageId: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Req() request: WorkspaceRequest,
  ) {
    return this.statusPages.unpublish(
      workspaceId,
      pageId,
      request.session!.userId,
      parseStatusPageVersion(ifMatch),
      getOrCreateRequestId(request),
    );
  }
}

export function parseStatusPageVersion(value: string | undefined): number {
  const match = /^"([1-9]\d*)"$/u.exec(value ?? "");
  if (!match) {
    throw new BadRequestException({
      code: "INVALID_IF_MATCH",
      message: "If-Match must contain the quoted status page version.",
    });
  }
  return Number(match[1]);
}
