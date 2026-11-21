import { Injectable, UnauthorizedException } from "@nestjs/common";
// Runtime imports are required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordHasher } from "./password-hasher.js";

@Injectable()
export class ReauthenticationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async reauthenticate(
    sessionId: string,
    userId: string,
    password: string,
    now = new Date(),
  ): Promise<Date> {
    const user = await this.database.db.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    const valid = user
      ? await this.passwordHasher.verifyPassword(user.passwordHash, password)
      : false;
    if (!valid) {
      throw new UnauthorizedException({
        code: "INVALID_CREDENTIALS",
        message: "Password is incorrect.",
      });
    }
    const updated = await this.database.db.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { reauthenticatedAt: now },
    });
    if (updated.count !== 1) {
      throw new UnauthorizedException({
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required.",
      });
    }
    return now;
  }
}
