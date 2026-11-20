import { BadRequestException, Injectable } from "@nestjs/common";
import { AccountTokenPurpose } from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { encryptAccountEmailToken } from "./account-email-outbox.js";
import {
  hashAccountToken,
  prepareAccountToken,
} from "./account-token.service.js";
import { normalizeEmail } from "./email.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordHasher } from "./password-hasher.js";

const invalidReset = {
  code: "INVALID_RESET_TOKEN",
  message: "The password reset link is invalid or has expired.",
} as const;

@Injectable()
export class PasswordResetService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async request(email: string): Promise<{ accepted: true }> {
    const user = await this.database.db.user.findFirst({
      where: {
        normalizedEmail: normalizeEmail(email),
        verifiedAt: { not: null },
      },
      select: { id: true, normalizedEmail: true },
    });
    if (user) {
      const token = prepareAccountToken(AccountTokenPurpose.RESET_PASSWORD);
      await this.database.db.$transaction(async (transaction) => {
        const stored = await transaction.accountToken.create({
          data: {
            userId: user.id,
            purpose: AccountTokenPurpose.RESET_PASSWORD,
            tokenHash: token.tokenHash,
            expiresAt: token.expiresAt,
          },
          select: { id: true },
        });
        await transaction.outboxEvent.create({
          data: {
            kind: "account.reset-password",
            aggregateId: stored.id,
            payload: {
              to: user.normalizedEmail,
              ...encryptAccountEmailToken(
                token.token,
                process.env.ACCOUNT_EMAIL_KEY ?? "",
              ),
              expiresAt: token.expiresAt.toISOString(),
            },
          },
        });
      });
    }
    return { accepted: true };
  }

  async complete(token: string, password: string, now = new Date()) {
    const passwordHash = await this.passwordHasher.hashPassword(password);
    const tokenHash = hashAccountToken(
      token,
      AccountTokenPurpose.RESET_PASSWORD,
    );
    const completed = await this.database.db.$transaction(
      async (transaction) => {
        const stored = await transaction.accountToken.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true },
        });
        if (!stored) return false;
        const consumed = await transaction.accountToken.updateMany({
          where: {
            id: stored.id,
            purpose: AccountTokenPurpose.RESET_PASSWORD,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (consumed.count !== 1) return false;
        await transaction.user.update({
          where: { id: stored.userId },
          data: { passwordHash },
        });
        await transaction.session.updateMany({
          where: { userId: stored.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return true;
      },
    );
    if (!completed) throw new BadRequestException(invalidReset);
    return { completed: true as const };
  }
}
