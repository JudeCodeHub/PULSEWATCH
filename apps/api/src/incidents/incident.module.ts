import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { WorkspaceModule } from "../workspaces/workspace.module.js";
import { IncidentController } from "./incident.controller.js";
import { IncidentService } from "./incident.service.js";

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [IncidentController],
  providers: [IncidentService],
})
export class IncidentModule {}
