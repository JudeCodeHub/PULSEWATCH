import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RequestThrottleService } from "../common/request-throttle.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { decryptMonitorHeaders } from "./monitor-secret.js";
import {
  runClassifiedProbe,
  type ClassifiedProbeInput,
  type ClassifiedProbeResult,
} from "./probe-outcome.js";
import type { CreateMonitorDto } from "./monitor.dto.js";

const MANUAL_TEST_COOLDOWN_MS = 30_000;

function acceptedStatusRanges(value: unknown) {
  if (
    typeof value !== "object" ||
    value === null ||
    !("acceptedStatusRanges" in value) ||
    !Array.isArray(value.acceptedStatusRanges)
  ) {
    throw new Error("INVALID_MONITOR_ASSERTIONS");
  }
  return value.acceptedStatusRanges as Array<{ from: number; to: number }>;
}

@Injectable()
export class ManualMonitorTestService {
  constructor(
    private readonly database: DatabaseService,
    private readonly throttle: RequestThrottleService,
  ) {}

  async testNow(
    workspaceId: string,
    monitorId: string,
    dependencies: {
      execute?: (input: ClassifiedProbeInput) => Promise<ClassifiedProbeResult>;
      decrypt?: typeof decryptMonitorHeaders;
      now?: () => Date;
    } = {},
  ) {
    let cooldown: { allowed: boolean; retryAfter: number };
    try {
      cooldown = await this.throttle.claimCooldown(
        "monitor-test-now",
        monitorId,
        MANUAL_TEST_COOLDOWN_MS,
      );
    } catch {
      throw new ServiceUnavailableException({
        code: "MANUAL_TEST_UNAVAILABLE",
        message: "Manual monitor testing is temporarily unavailable.",
      });
    }
    if (!cooldown.allowed) {
      throw new HttpException(
        {
          code: "MANUAL_TEST_RATE_LIMITED",
          message: "This monitor was tested recently. Try again later.",
          retryAfter: cooldown.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const monitor = await this.database.db.monitor.findFirst({
      where: { id: monitorId, workspaceId, deletedAt: null },
      select: {
        url: true,
        method: true,
        timeoutMs: true,
        assertions: true,
        maxLatencyMs: true,
        secret: { select: { encryptedHeaders: true, keyVersion: true } },
      },
    });
    if (!monitor) {
      throw new NotFoundException({
        code: "MONITOR_NOT_FOUND",
        message: "Monitor not found.",
      });
    }
    const headers = monitor.secret
      ? (dependencies.decrypt ?? decryptMonitorHeaders)(
          monitor.secret.encryptedHeaders,
          monitor.secret.keyVersion,
          `${workspaceId}:${monitorId}`,
        )
      : {};
    const testedAt = (dependencies.now ?? (() => new Date()))();
    const result = await (dependencies.execute ?? runClassifiedProbe)({
      url: monitor.url,
      method: monitor.method,
      timeoutMs: monitor.timeoutMs,
      headers,
      acceptedStatusRanges: acceptedStatusRanges(monitor.assertions),
      maxLatencyMs: monitor.maxLatencyMs,
    });
    return { ...result, testedAt };
  }

  async testConfiguration(
    workspaceId: string,
    actorId: string,
    input: CreateMonitorDto,
    execute: (
      input: ClassifiedProbeInput,
    ) => Promise<ClassifiedProbeResult> = runClassifiedProbe,
  ) {
    const cooldown = await this.throttle
      .claimCooldown(
        "monitor-test-draft",
        `${workspaceId}:${actorId}`,
        MANUAL_TEST_COOLDOWN_MS,
      )
      .catch(() => {
        throw new ServiceUnavailableException({
          code: "MANUAL_TEST_UNAVAILABLE",
          message: "Manual monitor testing is temporarily unavailable.",
        });
      });
    if (!cooldown.allowed) {
      throw new HttpException(
        {
          code: "MANUAL_TEST_RATE_LIMITED",
          message: "A configuration was tested recently. Try again later.",
          retryAfter: cooldown.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const testedAt = new Date();
    const result = await execute({
      url: input.url,
      method: input.method,
      timeoutMs: input.timeoutMs,
      headers: input.headers ?? {},
      acceptedStatusRanges: input.assertions.acceptedStatusRanges,
      maxLatencyMs: input.maxLatencyMs ?? null,
    });
    return { ...result, testedAt };
  }
}
