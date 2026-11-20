import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RequestThrottleService } from "../common/request-throttle.service.js";
import { normalizeEmail } from "./email.js";

type AuthThrottleKind = "login" | "reset";

const limits: Record<AuthThrottleKind, number> = {
  login: 5,
  reset: 3,
};

@Injectable()
export class AuthThrottleService {
  constructor(private readonly requests: RequestThrottleService) {}

  async enforce(kind: AuthThrottleKind, email: string, ip: string) {
    try {
      const decisions = await Promise.all([
        this.requests.check(
          `auth:${kind}:account`,
          normalizeEmail(email),
          limits[kind],
        ),
        this.requests.check(`auth:${kind}:ip`, ip, limits[kind]),
      ]);
      const denied = decisions.find((decision) => !decision.allowed);
      if (denied) {
        throw new HttpException(
          {
            code: "AUTH_RATE_LIMIT_EXCEEDED",
            message: "Too many authentication attempts. Try again later.",
            retryAfter: denied.retryAfter,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (error: unknown) {
      if (error instanceof HttpException) throw error;
      // Redis failure must not disclose whether the submitted account exists.
    }
  }
}
