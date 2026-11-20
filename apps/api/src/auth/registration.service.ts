import { ConflictException, Injectable } from "@nestjs/common";
import { isUniqueConstraintError } from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { normalizeEmail } from "./email.js";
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
      const user = await this.database.db.user.create({
        data: { normalizedEmail, passwordHash },
        select: {
          id: true,
          normalizedEmail: true,
          verifiedAt: true,
          createdAt: true,
        },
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
