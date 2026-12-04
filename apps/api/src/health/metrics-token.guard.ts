import { ForbiddenException, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { readApiEnvironment } from "@pulsewatch/config/server";

interface MetricsRequest {
  headers: Record<string, string | string[] | undefined>;
}

/**
 * GET /metrics is an internal operations endpoint (PRD §9's "restricted
 * GET /metrics"), not a user-facing one, so it is gated by a static
 * bearer token rather than a workspace session. With no METRICS_TOKEN
 * configured, the endpoint is unreachable by anyone rather than silently
 * open.
 */
@Injectable()
export class MetricsTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const token = readApiEnvironment(process.env).metricsToken;
    if (!token) {
      throw new ForbiddenException({
        code: "METRICS_NOT_CONFIGURED",
        message: "Metrics access is not configured.",
      });
    }
    const request = context.switchToHttp().getRequest<MetricsRequest>();
    const header = request.headers.authorization;
    const value = Array.isArray(header) ? header[0] : header;
    if (value !== `Bearer ${token}`) {
      throw new ForbiddenException({
        code: "METRICS_TOKEN_INVALID",
        message: "A valid metrics token is required.",
      });
    }
    return true;
  }
}
