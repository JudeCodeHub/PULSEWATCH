import {
  Controller,
  Param,
  ParseUUIDPipe,
  Req,
  Sse,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../auth/session.guard.js";
import { WorkspaceGuard } from "../workspaces/workspace.guard.js";
import type { WorkspaceRequest } from "../workspaces/workspace.guard.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkspaceUpdateStreamService } from "./workspace-update-stream.service.js";

@ApiTags("Workspace updates")
@Controller("workspaces/:workspaceId/updates")
@UseGuards(SessionGuard, WorkspaceGuard)
export class WorkspaceUpdateController {
  constructor(private readonly updates: WorkspaceUpdateStreamService) {}

  @Sse()
  @ApiOperation({ summary: "Subscribe to minimal workspace update hints" })
  stream(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Req() request: WorkspaceRequest,
  ) {
    return this.updates.stream(
      workspaceId,
      request.session!.id,
      request.session!.userId,
    );
  }
}
