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
import { SessionGuard } from "../auth/session.guard.js";
import { getOrCreateRequestId } from "../common/request-id.js";
import { WorkspaceGuard } from "../workspaces/workspace.guard.js";
import type { WorkspaceRequest } from "../workspaces/workspace.guard.js";
import {
  RequireWorkspacePermission,
  WorkspacePermission,
  WorkspacePermissionGuard,
} from "../workspaces/workspace-permission.guard.js";
// Runtime imports are required for Nest metadata and injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CreateIncidentUpdateDto,
  IncidentDetailQueryDto,
  IncidentListQueryDto,
  PublishIncidentUpdateDto,
} from "./incident.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { IncidentService } from "./incident.service.js";

@ApiTags("Incidents")
@Controller("workspaces/:workspaceId/incidents")
@UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
@RequireWorkspacePermission(WorkspacePermission.READ)
export class IncidentController {
  constructor(private readonly incidents: IncidentService) {}

  @Get()
  @ApiOperation({ summary: "List workspace incidents" })
  list(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Query() query: IncidentListQueryDto,
  ) {
    return this.incidents.list(workspaceId, query);
  }

  @Get(":incidentId")
  @ApiOperation({ summary: "Read an incident timeline and related checks" })
  detail(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("incidentId", new ParseUUIDPipe()) incidentId: string,
    @Query() query: IncidentDetailQueryDto,
  ) {
    return this.incidents.detail(workspaceId, incidentId, query);
  }

  @Post(":incidentId/acknowledgments")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_INCIDENTS)
  @ApiOperation({ summary: "Acknowledge an incident" })
  acknowledge(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("incidentId", new ParseUUIDPipe()) incidentId: string,
    @Req() request: WorkspaceRequest,
  ) {
    return this.incidents.acknowledge(
      workspaceId,
      incidentId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
  }

  @Post(":incidentId/updates")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_INCIDENTS)
  @ApiOperation({ summary: "Add a private incident update" })
  addUpdate(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("incidentId", new ParseUUIDPipe()) incidentId: string,
    @Body() input: CreateIncidentUpdateDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.incidents.addPrivateUpdate(
      workspaceId,
      incidentId,
      request.session!.userId,
      input.text,
      getOrCreateRequestId(request),
    );
  }

  @Post(":incidentId/public-updates/preview")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({
    summary: "Preview a public incident update before publishing",
  })
  previewPublicUpdate(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("incidentId", new ParseUUIDPipe()) incidentId: string,
    @Body() input: PublishIncidentUpdateDto,
  ) {
    return this.incidents.previewPublicUpdate(
      workspaceId,
      incidentId,
      input.text,
    );
  }

  @Post(":incidentId/public-updates")
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Publish a customer-facing incident update" })
  publishUpdate(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("incidentId", new ParseUUIDPipe()) incidentId: string,
    @Body() input: PublishIncidentUpdateDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.incidents.publishUpdate(
      workspaceId,
      incidentId,
      request.session!.userId,
      input.text,
      getOrCreateRequestId(request),
    );
  }
}
