import assert from "node:assert/strict";
import test from "node:test";

import { SessionService } from "../dist/auth/session.service.js";

test("session listing and revocation are scoped to the authenticated user", async () => {
  const calls = [];
  const database = {
    db: {
      session: {
        findMany: async (input) => {
          calls.push(input);
          return [
            {
              id: "current-id",
              createdAt: new Date(),
              expiresAt: new Date(),
              revokedAt: null,
            },
          ];
        },
        updateMany: async (input) => {
          calls.push(input);
          return { count: 1 };
        },
      },
    },
  };
  const service = new SessionService(database);
  const sessions = await service.list("user-id", "current-id");
  assert.equal(calls[0].where.userId, "user-id");
  assert.equal(sessions[0].current, true);
  assert.equal("tokenHash" in sessions[0], false);

  await service.revoke("user-id", "target-id");
  assert.deepEqual(calls[1].where, {
    id: "target-id",
    userId: "user-id",
    revokedAt: null,
  });
});

test("another user's session cannot be revoked", async () => {
  const database = {
    db: { session: { updateMany: async () => ({ count: 0 }) } },
  };
  const service = new SessionService(database);
  await assert.rejects(
    service.revoke("user-id", "other-session-id"),
    (error) => error.getResponse().code === "SESSION_NOT_FOUND",
  );
});
