import { createHash, randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { AccountTokenPurpose } from "@pulsewatch/database";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const TOKEN_BYTES = 32;
const TOKEN_HASH_DOMAIN = "pulsewatch:account-token:v1";

const TOKEN_LIFETIMES_MS: Readonly<Record<AccountTokenPurpose, number>> = {
  [AccountTokenPurpose.VERIFY_EMAIL]: 24 * 60 * 60 * 1_000,
  [AccountTokenPurpose.RESET_PASSWORD]: 30 * 60 * 1_000,
};

export interface IssuedAccountToken {
  token: string;
  expiresAt: Date;
}

export interface PreparedAccountToken extends IssuedAccountToken {
  tokenHash: string;
}

export function hashAccountToken(
  token: string,
  purpose: AccountTokenPurpose,
): string {
  return createHash("sha256")
    .update(TOKEN_HASH_DOMAIN)
    .update("\0")
    .update(purpose)
    .update("\0")
    .update(token)
    .digest("hex");
}

export function prepareAccountToken(
  purpose: AccountTokenPurpose,
  issuedAt = new Date(),
): PreparedAccountToken {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return {
    token,
    tokenHash: hashAccountToken(token, purpose),
    expiresAt: new Date(issuedAt.getTime() + TOKEN_LIFETIMES_MS[purpose]),
  };
}

@Injectable()
export class AccountTokenService {
  constructor(private readonly database: DatabaseService) {}

  async issue(
    userId: string,
    purpose: AccountTokenPurpose,
    issuedAt = new Date(),
  ): Promise<IssuedAccountToken> {
    const { token, tokenHash, expiresAt } = prepareAccountToken(
      purpose,
      issuedAt,
    );

    await this.database.db.accountToken.create({
      data: { userId, purpose, tokenHash, expiresAt },
      select: { id: true },
    });

    return { token, expiresAt };
  }
}
