import { Injectable } from "@nestjs/common";
import { argon2id, hash, needsRehash, verify, type HashOptions } from "argon2";

export const MAX_PASSWORD_BYTES = 1024;

export const ARGON2ID_OPTIONS = Object.freeze({
  type: argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32,
} satisfies HashOptions);

function passwordHasValidSize(password: string): boolean {
  const byteLength = Buffer.byteLength(password, "utf8");
  return byteLength > 0 && byteLength <= MAX_PASSWORD_BYTES;
}

@Injectable()
export class PasswordHasher {
  async hashPassword(password: string): Promise<string> {
    if (!passwordHasValidSize(password)) {
      throw new RangeError(
        `Password must contain between 1 and ${MAX_PASSWORD_BYTES} UTF-8 bytes.`,
      );
    }

    return hash(password, ARGON2ID_OPTIONS);
  }

  async verifyPassword(
    passwordHash: string,
    password: string,
  ): Promise<boolean> {
    if (
      !passwordHasValidSize(password) ||
      !passwordHash.startsWith("$argon2id$")
    ) {
      return false;
    }

    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  passwordNeedsRehash(passwordHash: string): boolean {
    try {
      return needsRehash(passwordHash, ARGON2ID_OPTIONS);
    } catch {
      return true;
    }
  }
}
