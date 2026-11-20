import { Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import { ApiCreatedResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../auth/session.guard.js";
import type { SessionRequest } from "../auth/session.service.js";
import { WorkspaceDto } from "./workspace.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CreateWorkspaceDto } from "./workspace.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkspaceService } from "./workspace.service.js";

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
    );
    return {
      ...workspace,
      role: "OWNER",
      createdAt: workspace.createdAt.toISOString(),
    };
  }
}
