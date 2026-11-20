import { createHash, randomBytes } from "node:crypto";
import { Injectable, UnauthorizedException } from "@nestjs/common";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { normalizeEmail } from "./email.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordHasher } from "./password-hasher.js";

export const SESSION_COOKIE_NAME = "pulsewatch_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

const invalidCredentials = {
  code: "INVALID_CREDENTIALS",
  message: "Email or password is incorrect.",
} as const;

export function hashSessionToken(token: string): string {
  return createHash("sha256")
    .update("pulsewatch:session:v1\0")
    .update(token)
    .digest("hex");
}

@Injectable()
export class LoginService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async login(email: string, password: string, now = new Date()) {
    const user = await this.database.db.user.findUnique({
      where: { normalizedEmail: normalizeEmail(email) },
      select: { id: true, passwordHash: true, verifiedAt: true },
    });
    const validPassword = user
      ? await this.passwordHasher.verifyPassword(user.passwordHash, password)
      : false;
    if (!user || !user.verifiedAt || !validPassword) {
      throw new UnauthorizedException(invalidCredentials);
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.database.db.session.create({
      data: {
        userId: user.id,
        tokenHash: hashSessionToken(token),
        expiresAt,
      },
      select: { id: true },
    });
    return { token, expiresAt };
  }
}
