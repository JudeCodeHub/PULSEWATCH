import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import {
  AlertDestinationController,
  AlertDestinationVerificationController,
} from "./alert-destination.controller.js";
import { EmailDestinationService } from "./email-destination.service.js";
import { WebhookDestinationService } from "./webhook-destination.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [
    AlertDestinationController,
    AlertDestinationVerificationController,
  ],
  providers: [EmailDestinationService, WebhookDestinationService],
})
export class AlertDestinationModule {}
