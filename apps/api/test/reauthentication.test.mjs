import assert from "node:assert/strict";
import test from "node:test";

import { RecentReauthenticationGuard } from "../dist/auth/recent-reauthentication.guard.js";
import { ReauthenticationService } from "../dist/auth/reauthentication.service.js";

test("reauthentication proof is stored on the active user session", async () => {
  let update;
  const service = new ReauthenticationService(
    {
      db: {
        user: { findUnique: async () => ({ passwordHash: "hash" }) },
        session: {
          updateMany: async (input) => {
            update = input;
            return { count: 1 };
          },
        },
      },
    },
    { verifyPassword: async () => true },
  );
  const now = new Date("2026-11-21T00:00:00.000Z");
  await service.reauthenticate("session-id", "user-id", "password", now);
  assert.deepEqual(update.where, {
    id: "session-id",
    userId: "user-id",
    revokedAt: null,
  });
  assert.equal(update.data.reauthenticatedAt, now);
});

test("sensitive actions reject missing or stale proof", () => {
  const guard = new RecentReauthenticationGuard();
  const context = (reauthenticatedAt) => ({
    switchToHttp: () => ({
      getRequest: () => ({ session: { reauthenticatedAt } }),
    }),
  });

  assert.equal(guard.canActivate(context(new Date())), true);
  assert.throws(
    () => guard.canActivate(context(new Date(Date.now() - 6 * 60 * 1_000))),
    (error) =>
      error.getStatus() === 403 &&
      error.getResponse().code === "REAUTHENTICATION_REQUIRED",
  );
});
