import { ForbiddenException, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import type { SessionRequest } from "./session.service.js";

export const RECENT_REAUTHENTICATION_MS = 5 * 60 * 1_000;

@Injectable()
export class RecentReauthenticationGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const session = context.switchToHttp().getRequest<SessionRequest>().session;
    if (
      !session?.reauthenticatedAt ||
      Date.now() - session.reauthenticatedAt.getTime() >
        RECENT_REAUTHENTICATION_MS
    ) {
      throw new ForbiddenException({
        code: "REAUTHENTICATION_REQUIRED",
        message: "Recent reauthentication is required.",
      });
    }
    return true;
  }
}
