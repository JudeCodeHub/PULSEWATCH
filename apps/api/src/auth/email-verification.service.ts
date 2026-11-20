import { BadRequestException, Injectable } from "@nestjs/common";
import { AccountTokenPurpose } from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { hashAccountToken } from "./account-token.service.js";
import type { VerifiedEmailDto } from "./email-verification.dto.js";

const invalidTokenResponse = {
  code: "INVALID_VERIFICATION_TOKEN",
  message: "The verification link is invalid or has expired.",
} as const;

@Injectable()
export class EmailVerificationService {
  constructor(private readonly database: DatabaseService) {}

  async verify(token: string, now = new Date()): Promise<VerifiedEmailDto> {
    const tokenHash = hashAccountToken(token, AccountTokenPurpose.VERIFY_EMAIL);

    const verified = await this.database.db.$transaction(
      async (transaction) => {
        const accountToken = await transaction.accountToken.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true },
        });
        if (!accountToken) return false;

        const consumed = await transaction.accountToken.updateMany({
          where: {
            id: accountToken.id,
            purpose: AccountTokenPurpose.VERIFY_EMAIL,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (consumed.count !== 1) return false;

        await transaction.user.update({
          where: { id: accountToken.userId },
          data: { verifiedAt: now },
          select: { id: true },
        });
        return true;
      },
    );

    if (!verified) throw new BadRequestException(invalidTokenResponse);
    return { verified: true };
  }
}
