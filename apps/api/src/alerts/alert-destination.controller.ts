import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Param,
  ParseUUIDPipe,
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
  CreateEmailDestinationDto,
  CreateWebhookDestinationDto,
  ReplaceAlertSubscriptionsDto,
  UpdateAlertDestinationDto,
  VerifyEmailDestinationDto,
} from "./alert-destination.dto.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { EmailDestinationService } from "./email-destination.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WebhookDestinationService } from "./webhook-destination.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AlertDestinationManagementService } from "./alert-destination-management.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AlertSubscriptionService } from "./alert-subscription.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AlertDestinationTestService } from "./alert-destination-test.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { NotificationDeliveryHistoryService } from "./notification-delivery-history.service.js";

@ApiTags("Alert destinations")
@Controller("workspaces/:workspaceId/alert-destinations")
export class AlertDestinationController {
  constructor(
    private readonly emailDestinations: EmailDestinationService,
    private readonly webhookDestinations: WebhookDestinationService,
    private readonly destinationManagement: AlertDestinationManagementService,
    private readonly subscriptions: AlertSubscriptionService,
    private readonly destinationTests: AlertDestinationTestService,
    private readonly deliveryHistory: NotificationDeliveryHistoryService,
  ) {}

  @Get()
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "List alert destinations with masked credentials" })
  list(@Param("workspaceId", new ParseUUIDPipe()) workspaceId: string) {
    return this.destinationManagement.list(workspaceId);
  }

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

  @Post("webhook")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Create a secure HTTPS webhook destination" })
  createWebhook(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Body() input: CreateWebhookDestinationDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.webhookDestinations.create(
      workspaceId,
      request.session!.userId,
      input.name,
      input.url,
      getOrCreateRequestId(request),
    );
  }

  @Get(":destinationId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Read a masked webhook destination" })
  getWebhook(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
  ) {
    return this.destinationManagement.get(workspaceId, destinationId);
  }

  @Patch(":destinationId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Update or disable an alert destination" })
  update(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
    @Body() input: UpdateAlertDestinationDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.destinationManagement.update(
      workspaceId,
      destinationId,
      request.session!.userId,
      input,
      getOrCreateRequestId(request),
    );
  }

  @Delete(":destinationId")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Delete an alert destination" })
  remove(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
    @Req() request: WorkspaceRequest,
  ) {
    return this.destinationManagement.remove(
      workspaceId,
      destinationId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
  }

  @Get(":destinationId/subscriptions")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Read destination alert subscriptions" })
  getSubscriptions(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
  ) {
    return this.subscriptions.get(workspaceId, destinationId);
  }

  @Put(":destinationId/subscriptions")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Replace destination alert subscriptions" })
  replaceSubscriptions(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
    @Body() input: ReplaceAlertSubscriptionsDto,
    @Req() request: WorkspaceRequest,
  ) {
    return this.subscriptions.replace(
      workspaceId,
      destinationId,
      request.session!.userId,
      input,
      getOrCreateRequestId(request),
    );
  }

  @Post(":destinationId/test")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Send a throttled destination test" })
  testDestination(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
    @Req() request: WorkspaceRequest,
  ) {
    return this.destinationTests.test(
      workspaceId,
      destinationId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
  }

  @Post(":destinationId/rotate-signing-secret")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.MANAGE_CONFIGURATION)
  @ApiOperation({ summary: "Rotate a webhook signing secret" })
  rotateSigningSecret(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
    @Param("destinationId", new ParseUUIDPipe()) destinationId: string,
    @Req() request: WorkspaceRequest,
  ) {
    return this.webhookDestinations.rotateSigningSecret(
      workspaceId,
      destinationId,
      request.session!.userId,
      getOrCreateRequestId(request),
    );
  }

  @Get("history/deliveries")
  @UseGuards(SessionGuard, WorkspaceGuard, WorkspacePermissionGuard)
  @RequireWorkspacePermission(WorkspacePermission.READ)
  @ApiOperation({ summary: "List notification delivery history" })
  deliveryHistoryList(
    @Param("workspaceId", new ParseUUIDPipe()) workspaceId: string,
  ) {
    return this.deliveryHistory.list(workspaceId);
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
