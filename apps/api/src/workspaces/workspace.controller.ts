import {
  Body,
  Controller,
  Delete,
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
import { RecentReauthenticationGuard } from "../auth/recent-reauthentication.guard.js";
import type { SessionRequest } from "../auth/session.service.js";
import { WorkspaceDetailsDto, WorkspaceDto } from "./workspace.dto.js";
// Nest needs this value import for emitted DTO validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CreateWorkspaceDto,
  DeleteWorkspaceDto,
  UpdateWorkspaceSettingsDto,
} from "./workspace.dto.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkspaceService } from "./workspace.service.js";
import { WorkspaceGuard, type WorkspaceRequest } from "./workspace.guard.js";
import { InvitationDto } from "./invitation.dto.js";
// Nest requires runtime imports for DTO and dependency injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AcceptInvitationDto, CreateInvitationDto } from "./invitation.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { InvitationService } from "./invitation.service.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { TransferOwnershipDto, UpdateMemberRoleDto } from "./member.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { MemberService } from "./member.service.js";
import {
  RequireWorkspacePermission,
  WorkspacePermission,
  WorkspacePermissionGuard,
} from "./workspace-permission.guard.js";

@ApiTags("Workspaces")
@Controller("workspaces")
export class WorkspaceController {
  constructor(
    private readonly workspaces: WorkspaceService,
    private readonly invitations: InvitationService,
    private readonly members: MemberService,
  ) {}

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

  @Get()
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: "List workspaces available to the current user" })
  async list(@Req() request: SessionRequest): Promise<WorkspaceDetailsDto[]> {
    const memberships = await this.workspaces.list(request.session!.userId);
    return memberships.map(({ role, workspace }) => ({
      ...workspace,
      role,
      createdAt: workspace.createdAt.toISOString(),
    }));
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

  @Post(":workspaceId/invitations")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MEMBERS)
  @ApiOperation({ summary: "Invite a workspace member" })
  @ApiCreatedResponse({ type: InvitationDto })
  async invite(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateInvitationDto,
    @Req() request: WorkspaceRequest,
  ): Promise<InvitationDto> {
    const invitation = await this.invitations.create(
      workspaceId,
      request.session!.userId,
      input.email,
      input.role,
      getOrCreateRequestId(request),
    );
    return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
  }

  @Get(":workspaceId/invitations")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MEMBERS)
  listInvitations(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
  ) {
    return this.invitations.list(workspaceId);
  }

  @Post(":workspaceId/invitations/:invitationId/resend")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MEMBERS)
  async resendInvitation(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @Req() request: WorkspaceRequest,
  ): Promise<InvitationDto> {
    const invitation = await this.invitations.resend(
      workspaceId,
      invitationId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
    return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
  }

  @Delete(":workspaceId/invitations/:invitationId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MEMBERS)
  async revokeInvitation(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @Req() request: WorkspaceRequest,
  ): Promise<void> {
    await this.invitations.revoke(
      workspaceId,
      invitationId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
  }

  @Post("invitations/accept")
  @UseGuards(SessionGuard)
  @ApiOperation({ summary: "Accept a workspace invitation" })
  async acceptInvitation(
    @Body() input: AcceptInvitationDto,
    @Req() request: SessionRequest,
  ) {
    return this.invitations.accept(
      request.session!.userId,
      input.token,
      getOrCreateRequestId(request),
    );
  }

  @Get(":workspaceId/members")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.READ)
  listMembers(@Param("workspaceId", new ParseUUIDPipe()) workspaceId: string) {
    return this.members.list(workspaceId);
  }

  @Patch(":workspaceId/members/:userId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MEMBERS)
  updateMemberRole(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @Body() input: UpdateMemberRoleDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.members.updateRole(
      workspaceId,
      userId,
      request.session!.userId,
      request.workspaceAccess!.role,
      input.role,
      getOrCreateRequestId(request),
    );
  }

  @Delete(":workspaceId/members/:userId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_MEMBERS)
  async removeMember(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @Req() request: WorkspaceRequest,
  ): Promise<void> {
    await this.members.remove(
      workspaceId,
      userId,
      request.session!.userId,
      request.workspaceAccess!.role,
      getOrCreateRequestId(request),
    );
  }

  @Patch(":workspaceId/ownership")
  @UseGuards(
    SessionGuard,
    WorkspaceGuard,
    WorkspacePermissionGuard,
    RecentReauthenticationGuard,
  )
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_OWNERSHIP)
  async transferOwnership(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: TransferOwnershipDto,
    @Req() request: WorkspaceRequest,
  ): Promise<void> {
    await this.members.transferOwnership(
      workspaceId,
      request.session!.userId,
      input.userId,
      getOrCreateRequestId(request),
    );
  }

  @Delete(":workspaceId")
  @UseGuards(
    SessionGuard,
    WorkspaceGuard,
    WorkspacePermissionGuard,
    RecentReauthenticationGuard,
  )
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_OWNERSHIP)
  async deleteWorkspace(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: DeleteWorkspaceDto,
    @Req() request: WorkspaceRequest,
  ): Promise<void> {
    await this.workspaces.tombstone(
      workspaceId,
      request.session!.userId,
      input.confirmationName,
      getOrCreateRequestId(request),
    );
  }
}
