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
  CheckHistoryQueryDto,
  HistoricalMetricsQueryDto,
  MetricsQueryDto,
} from "./metrics.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { MetricsService } from "./metrics.service.js";

@ApiTags("Metrics")
@Controller("workspaces/:workspaceId/monitors/:monitorId")
@UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
@RequireWorkspacePermission(WorkspacePermission.READ)
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get("metrics")
  @ApiOperation({ summary: "Read monitor availability and latency metrics" })
  summary(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Query() query: MetricsQueryDto,
  ) {
    return this.metrics.summary(workspaceId, monitorId, query.window);
  }

  @Get("metrics/history")
  @ApiOperation({ summary: "Read bounded hourly historical monitor metrics" })
  historical(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Query() query: HistoricalMetricsQueryDto,
  ) {
    return this.metrics.historical(workspaceId, monitorId, query);
  }

  @Get("checks")
  @ApiOperation({ summary: "Page through monitor check history" })
  checks(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("monitorId", new ParseUUIDPipe()) monitorId: string,
    @Query() query: CheckHistoryQueryDto,
  ) {
    return this.metrics.checkHistory(workspaceId, monitorId, query);
  }
}
