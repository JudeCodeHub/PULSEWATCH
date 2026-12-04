import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../auth/session.guard.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RedisHealthService } from "./redis-health.service.js";

/**
 * Backs the web app's monitoring-delay banner (PRD §13 "Redis
 * unavailable" row: show a banner, but keep serving DB-backed reads).
 * Session-gated rather than public: this reports internal
 * infrastructure state, and only signed-in users need it for the
 * banner.
 */
@ApiTags("Platform status")
@Controller("platform-status")
@UseGuards(SessionGuard)
export class PlatformStatusController {
  constructor(private readonly redisHealth: RedisHealthService) {}

  @Get()
  @ApiOperation({
    summary: "Report whether supporting infrastructure is degraded",
  })
  async status(): Promise<{ redisAvailable: boolean }> {
    return { redisAvailable: await this.redisHealth.isAvailable() };
  }
}
