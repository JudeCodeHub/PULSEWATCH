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
// Runtime imports are required for Nest metadata and injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  IncidentDetailQueryDto,
  IncidentListQueryDto,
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
}
