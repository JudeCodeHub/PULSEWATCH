import assert from "node:assert/strict";
import test from "node:test";

import {
  hashSessionToken,
  LoginService,
  SESSION_TTL_MS,
} from "../dist/auth/login.service.js";

test("verified credentials create a seven-day opaque hashed session", async () => {
  const writes = [];
  const user = {
    id: "019abf24-1732-7b8f-a7be-5c0b46d732aa",
    passwordHash: "$argon2id$stored",
    verifiedAt: new Date(),
  };
  const database = {
    db: {
      user: { findUnique: async () => user },
      session: {
        create: async (input) => {
          writes.push(input);
          return { id: "session-id" };
        },
      },
    },
  };
  const passwordHasher = { verifyPassword: async () => true };
  const service = new LoginService(database, passwordHasher);
  const now = new Date("2026-11-20T00:00:00.000Z");
  const session = await service.login(" OWNER@EXAMPLE.COM ", "valid", now);

  assert.match(session.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(session.expiresAt.getTime() - now.getTime(), SESSION_TTL_MS);
  assert.equal(writes[0].data.tokenHash, hashSessionToken(session.token));
  assert.equal(JSON.stringify(writes[0]).includes(session.token), false);
  assert.equal(writes[0].data.userId, user.id);
});
