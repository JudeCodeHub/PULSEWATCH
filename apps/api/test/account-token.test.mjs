import assert from "node:assert/strict";
import test from "node:test";

import { AccountTokenPurpose } from "@pulsewatch/database";

import {
  AccountTokenService,
  hashAccountToken,
} from "../dist/auth/account-token.service.js";

const userId = "019abf24-1732-7b8f-a7be-5c0b46d732aa";

function createRecorder() {
  const writes = [];
  const database = {
    db: {
      accountToken: {
        create: async (input) => {
          writes.push(input);
          return { id: "019abf24-5dc6-785b-a493-d749c1290fa3" };
        },
      },
    },
  };

  return { service: new AccountTokenService(database), writes };
}

test("account token hashes are deterministic and purpose-bound", () => {
  const token = "fixed-test-token";
  const verificationHash = hashAccountToken(
    token,
    AccountTokenPurpose.VERIFY_EMAIL,
  );
  const resetHash = hashAccountToken(token, AccountTokenPurpose.RESET_PASSWORD);

  assert.match(verificationHash, /^[a-f0-9]{64}$/);
  assert.equal(
    verificationHash,
    hashAccountToken(token, AccountTokenPurpose.VERIFY_EMAIL),
  );
  assert.notEqual(verificationHash, resetHash);
  assert.equal(verificationHash.includes(token), false);
});

test("verification tokens are random, hashed in storage, and expire after 24 hours", async () => {
  const { service, writes } = createRecorder();
  const issuedAt = new Date("2026-11-20T00:00:00.000Z");
  const first = await service.issue(
    userId,
    AccountTokenPurpose.VERIFY_EMAIL,
    issuedAt,
  );
  const second = await service.issue(
    userId,
    AccountTokenPurpose.VERIFY_EMAIL,
    issuedAt,
  );

  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, second.token);
  assert.equal(first.expiresAt.toISOString(), "2026-11-21T00:00:00.000Z");
  assert.equal(
    writes[0].data.tokenHash,
    hashAccountToken(first.token, AccountTokenPurpose.VERIFY_EMAIL),
  );
  assert.equal(JSON.stringify(writes[0]).includes(first.token), false);
  assert.equal(writes[0].data.purpose, AccountTokenPurpose.VERIFY_EMAIL);
});

test("password reset tokens expire after 30 minutes", async () => {
  const { service, writes } = createRecorder();
  const issuedAt = new Date("2026-11-20T00:00:00.000Z");
  const issued = await service.issue(
    userId,
    AccountTokenPurpose.RESET_PASSWORD,
    issuedAt,
  );

  assert.equal(issued.expiresAt.toISOString(), "2026-11-20T00:30:00.000Z");
  assert.equal(writes[0].data.purpose, AccountTokenPurpose.RESET_PASSWORD);
  assert.equal(JSON.stringify(writes[0]).includes(issued.token), false);
});
