import assert from "node:assert/strict";
import test from "node:test";

import {
  sessionTokenFromCookie,
  SessionService,
} from "../dist/auth/session.service.js";
import { hashSessionToken } from "../dist/auth/login.service.js";

test("active session cookies authenticate and logout revokes the current session", async () => {
  const token = "A".repeat(43);
  const calls = [];
  const stored = {
    id: "019abf24-5dc6-785b-a493-d749c1290fa3",
    userId: "019abf24-1732-7b8f-a7be-5c0b46d732aa",
    expiresAt: new Date("2026-11-27T00:00:00.000Z"),
  };
  const database = {
    db: {
      session: {
        findFirst: async (input) => {
          calls.push(input);
          return stored;
        },
        updateMany: async (input) => {
          calls.push(input);
          return { count: 1 };
        },
      },
    },
  };
  const service = new SessionService(database);
  const session = await service.authenticate(
    `other=value; pulsewatch_session=${token}`,
    new Date("2026-11-20T00:00:00.000Z"),
  );
  assert.equal(session.id, stored.id);
  assert.equal(calls[0].where.tokenHash, hashSessionToken(token));
  assert.equal(calls[0].where.revokedAt, null);
  assert.deepEqual(calls[0].where.expiresAt, {
    gt: new Date("2026-11-20T00:00:00.000Z"),
  });

  await service.logout(stored.id, new Date("2026-11-20T01:00:00.000Z"));
  assert.equal(calls[1].where.id, stored.id);
  assert.equal(
    calls[1].data.revokedAt.toISOString(),
    "2026-11-20T01:00:00.000Z",
  );
  assert.equal(sessionTokenFromCookie("pulsewatch_session=invalid"), undefined);
});
