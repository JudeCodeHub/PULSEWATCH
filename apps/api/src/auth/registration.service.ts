import { ConflictException, Injectable } from "@nestjs/common";
import {
  AccountTokenPurpose,
  isUniqueConstraintError,
} from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { normalizeEmail } from "./email.js";
import { prepareAccountToken } from "./account-token.service.js";
import { encryptAccountEmailToken } from "./account-email-outbox.js";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordHasher } from "./password-hasher.js";
import type { RegisteredAccountDto } from "./registration.dto.js";

@Injectable()
export class RegistrationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async register(
    email: string,
    password: string,
  ): Promise<RegisteredAccountDto> {
    const normalizedEmail = normalizeEmail(email);
    const passwordHash = await this.passwordHasher.hashPassword(password);

    try {
      const user = await this.database.db.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: { normalizedEmail, passwordHash },
          select: {
            id: true,
            normalizedEmail: true,
            verifiedAt: true,
            createdAt: true,
          },
        });
        const token = prepareAccountToken(AccountTokenPurpose.VERIFY_EMAIL);
        const accountToken = await transaction.accountToken.create({
          data: {
            userId: created.id,
            purpose: AccountTokenPurpose.VERIFY_EMAIL,
            tokenHash: token.tokenHash,
            expiresAt: token.expiresAt,
          },
          select: { id: true },
        });
        await transaction.outboxEvent.create({
          data: {
            kind: "account.verify-email",
            aggregateId: accountToken.id,
            payload: {
              to: created.normalizedEmail,
              ...encryptAccountEmailToken(
                token.token,
                process.env.ACCOUNT_EMAIL_KEY ?? "",
              ),
              expiresAt: token.expiresAt.toISOString(),
            },
          },
        });
        return created;
      });

      return {
        id: user.id,
        email: user.normalizedEmail,
        verified: user.verifiedAt !== null,
        createdAt: user.createdAt.toISOString(),
      };
    } catch (error: unknown) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: "EMAIL_UNAVAILABLE",
          message: "Unable to register this email.",
        });
      }
      throw error;
    }
  }
}
