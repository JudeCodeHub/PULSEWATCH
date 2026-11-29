import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import {
  AlertDestinationController,
  AlertDestinationVerificationController,
} from "./alert-destination.controller.js";
import { EmailDestinationService } from "./email-destination.service.js";
import { WebhookDestinationService } from "./webhook-destination.service.js";
import { AlertDestinationManagementService } from "./alert-destination-management.service.js";
import { AlertSubscriptionService } from "./alert-subscription.service.js";
import { AlertDestinationTestService } from "./alert-destination-test.service.js";
import { NotificationDeliveryHistoryService } from "./notification-delivery-history.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [
    AlertDestinationController,
    AlertDestinationVerificationController,
  ],
  providers: [
    EmailDestinationService,
    WebhookDestinationService,
    AlertDestinationManagementService,
    AlertSubscriptionService,
    AlertDestinationTestService,
    NotificationDeliveryHistoryService,
  ],
})
export class AlertDestinationModule {}
