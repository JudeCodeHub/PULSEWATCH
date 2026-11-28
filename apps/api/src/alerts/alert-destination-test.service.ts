import {
  BadGatewayException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { appendAuditEvent } from "../audit/audit-event.js";
import { createLocalSmtpSender } from "../auth/account-email-outbox.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RequestThrottleService } from "../common/request-throttle.service.js";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { decryptMonitorHeaders } from "../monitors/monitor-secret.js";
import {
  runClassifiedProbe,
  type ClassifiedProbeInput,
  type ClassifiedProbeResult,
} from "../monitors/probe-outcome.js";
import type { AccountEmailSender } from "../auth/account-email-outbox.js";

const DESTINATION_TEST_COOLDOWN_MS = 60_000;

type DestinationTestDependencies = {
  sendEmail?: AccountEmailSender;
  executeWebhook?: (
    input: ClassifiedProbeInput,
  ) => Promise<ClassifiedProbeResult>;
  now?: () => Date;
};

@Injectable()
export class AlertDestinationTestService {
  constructor(
    private readonly database: DatabaseService,
    private readonly throttle: RequestThrottleService,
  ) {}

  async test(
    workspaceId: string,
    destinationId: string,
    actorId: string,
    requestId: string,
    dependencies: DestinationTestDependencies = {},
  ) {
    let cooldown: { allowed: boolean; retryAfter: number };
    try {
      cooldown = await this.throttle.claimCooldown(
        "alert-destination-test",
        destinationId,
        DESTINATION_TEST_COOLDOWN_MS,
      );
    } catch {
      throw new ServiceUnavailableException({
        code: "DESTINATION_TEST_UNAVAILABLE",
        message: "Destination testing is temporarily unavailable.",
      });
    }
    if (!cooldown.allowed) {
      throw new HttpException(
        {
          code: "DESTINATION_TEST_RATE_LIMITED",
          message: "This destination was tested recently. Try again later.",
          retryAfter: cooldown.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const destination = await this.database.db.alertDestination.findFirst({
      where: { id: destinationId, workspaceId, deletedAt: null },
      select: {
        id: true,
        name: true,
        type: true,
        enabled: true,
        verifiedAt: true,
        encryptedConfig: true,
        keyVersion: true,
      },
    });
    if (!destination) throw new NotFoundException("Destination not found.");
    if (!destination.enabled) {
      throw new ConflictException({
        code: "DESTINATION_DISABLED",
        message: "Enable this destination before testing it.",
      });
    }
    if (destination.type === "EMAIL" && !destination.verifiedAt) {
      throw new ConflictException({
        code: "DESTINATION_NOT_VERIFIED",
        message: "Verify this email destination before testing it.",
      });
    }

    const config = decryptMonitorHeaders(
      destination.encryptedConfig,
      destination.keyVersion,
      `alert-destination:${workspaceId}:${destinationId}`,
    );
    const testedAt = (dependencies.now ?? (() => new Date()))();
    let successful = false;
    let safeErrorCode: string | null = null;
    try {
      if (destination.type === "EMAIL") {
        const sender = dependencies.sendEmail ?? this.createEmailSender();
        await sender({
          to: config.email ?? "",
          subject: "PulseWatch destination test",
          text: `PulseWatch successfully tested the “${destination.name}” alert destination at ${testedAt.toISOString()}.`,
        });
      } else {
        const result = await (
          dependencies.executeWebhook ?? runClassifiedProbe
        )({
          url: config.url ?? "",
          method: "GET",
          timeoutMs: 10_000,
          headers: {
            "user-agent": "PulseWatch-Destination-Test/1.0",
          },
          acceptedStatusRanges: [{ from: 200, to: 399 }],
          maxLatencyMs: null,
        });
        if (result.outcome !== "SUCCESS") {
          safeErrorCode = result.safeErrorCode ?? "DESTINATION_TEST_FAILED";
          throw new Error(safeErrorCode);
        }
      }
      successful = true;
    } catch {
      safeErrorCode ??= "DESTINATION_TEST_FAILED";
    }

    await this.database.db.$transaction((transaction) =>
      appendAuditEvent(transaction, {
        workspaceId,
        actorId,
        action: successful
          ? "alert_destination.test_succeeded"
          : "alert_destination.test_failed",
        resourceType: "alert_destination",
        resourceId: destinationId,
        changedFields: [],
        requestId,
      }),
    );
    if (!successful) {
      throw new BadGatewayException({
        code: safeErrorCode,
        message: "The destination test could not be delivered.",
      });
    }
    return { successful: true, testedAt };
  }

  private createEmailSender() {
    return createLocalSmtpSender({
      host: process.env.SMTP_HOST ?? "127.0.0.1",
      port: Number(process.env.SMTP_PORT ?? "1025"),
      from: process.env.EMAIL_FROM ?? "no-reply@pulsewatch.local",
    });
  }
}
