import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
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
  CreateEmailDestinationDto,
  VerifyEmailDestinationDto,
} from "./alert-destination.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { EmailDestinationService } from "./email-destination.service.js";

@ApiTags("Alert destinations")
@Controller("workspaces/:workspaceId/alert-destinations")
export class AlertDestinationController {
  constructor(private readonly emailDestinations: EmailDestinationService) {}

  @Post("email")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Create an unverified email destination" })
  createEmail(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateEmailDestinationDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.emailDestinations.create(
      workspaceId,
      request.session!.userId,
      input.name,
      input.email,
      getOrCreateRequestId(request),
    );
  }
}

@ApiTags("Alert destinations")
@Controller("alert-destinations")
export class AlertDestinationVerificationController {
  constructor(private readonly emailDestinations: EmailDestinationService) {}

  @Post("verify-email")
  @ApiOperation({ summary: "Verify an email alert destination" })
  verifyEmail(@Body() input: VerifyEmailDestinationDto) {
    return this.emailDestinations.verify(input.token);
  }
}
