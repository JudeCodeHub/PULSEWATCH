import {
  Controller,
  Get,
  Header,
  HttpException,
  HttpStatus,
  Param,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RequestThrottleService } from "../common/request-throttle.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { StatusPageService } from "./status-page.service.js";

interface PublicRequest {
  ip?: string;
  socket: { remoteAddress?: string };
}

const PUBLIC_READ_LIMIT_PER_MINUTE = 120;

/**
 * PRD FR-10: public output is cached for at most 15 seconds, so an
 * unpublish or a published-update takes effect for every visitor within
 * that bound without a separate invalidation path to maintain.
 */
const PUBLIC_CACHE_CONTROL = "public, max-age=15, must-revalidate";

@ApiTags("Public status pages")
@Controller("public/status-pages")
export class PublicStatusPageController {
  constructor(
    private readonly statusPages: StatusPageService,
    private readonly throttle: RequestThrottleService,
  ) {}

  @Get(":slug")
  @Header("Cache-Control", PUBLIC_CACHE_CONTROL)
  @ApiOperation({ summary: "Read a published public status page" })
  async getPage(
    @Param("slug") slug: string,
    @Req() request: PublicRequest,
  ) {
    await this.enforceLimit(request);
    return this.statusPages.getPublished(slug);
  }

  @Get(":slug/incidents")
  @Header("Cache-Control", PUBLIC_CACHE_CONTROL)
  @ApiOperation({ summary: "Read a published status page's public incidents" })
  async getIncidents(
    @Param("slug") slug: string,
    @Req() request: PublicRequest,
  ) {
    await this.enforceLimit(request);
    return this.statusPages.getPublicIncidents(slug);
  }

  private async enforceLimit(request: PublicRequest): Promise<void> {
    const identity = request.ip ?? request.socket.remoteAddress ?? "unknown";
    let decision: { allowed: boolean; retryAfter: number };
    try {
      decision = await this.throttle.check(
        "public-status-read",
        identity,
        PUBLIC_READ_LIMIT_PER_MINUTE,
      );
    } catch {
      throw new ServiceUnavailableException({
        code: "PUBLIC_STATUS_UNAVAILABLE",
        message: "Public status pages are temporarily unavailable.",
      });
    }
    if (!decision.allowed) {
      throw new HttpException(
        {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Try again later.",
          retryAfter: decision.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
