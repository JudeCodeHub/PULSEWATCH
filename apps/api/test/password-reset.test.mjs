import assert from "node:assert/strict";
import test from "node:test";

import { PasswordResetService } from "../dist/auth/password-reset.service.js";

test("unknown reset emails receive the same accepted response without writes", async () => {
  let transactionCalled = false;
  const database = {
    db: {
      user: { findFirst: async () => null },
      $transaction: async () => {
        transactionCalled = true;
      },
    },
  };
  const service = new PasswordResetService(database, {});
  assert.deepEqual(await service.request("unknown@example.com"), {
    accepted: true,
  });
  assert.equal(transactionCalled, false);
});

test("reset completion consumes its token, changes password, and revokes sessions", async () => {
  const calls = [];
  const transaction = {
    accountToken: {
      findUnique: async () => ({ id: "token-id", userId: "user-id" }),
      updateMany: async (input) => {
        calls.push(["token", input]);
        return { count: 1 };
      },
    },
    user: { update: async (input) => calls.push(["user", input]) },
    session: { updateMany: async (input) => calls.push(["sessions", input]) },
  };
  const database = { db: { $transaction: async (work) => work(transaction) } };
  const hasher = { hashPassword: async () => "new-password-hash" };
  const service = new PasswordResetService(database, hasher);
  assert.deepEqual(
    await service.complete("A".repeat(43), "new secure password"),
    { completed: true },
  );
  assert.equal(calls[0][1].where.usedAt, null);
  assert.equal(calls[1][1].data.passwordHash, "new-password-hash");
  assert.equal(calls[2][1].where.userId, "user-id");
  assert.ok(calls[2][1].data.revokedAt instanceof Date);
});

test("used reset tokens fail without changing the account", async () => {
  let accountChanged = false;
  const transaction = {
    accountToken: {
      findUnique: async () => ({ id: "token-id", userId: "user-id" }),
      updateMany: async () => ({ count: 0 }),
    },
    user: { update: async () => (accountChanged = true) },
    session: { updateMany: async () => (accountChanged = true) },
  };
  const database = { db: { $transaction: async (work) => work(transaction) } };
  const hasher = { hashPassword: async () => "new-password-hash" };
  const service = new PasswordResetService(database, hasher);
  await assert.rejects(
    service.complete("A".repeat(43), "new secure password"),
    (error) => error.getResponse().code === "INVALID_RESET_TOKEN",
  );
  assert.equal(accountChanged, false);
});
