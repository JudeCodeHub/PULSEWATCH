import assert from "node:assert/strict";
import test from "node:test";

import {
  ARGON2ID_OPTIONS,
  MAX_PASSWORD_BYTES,
  PasswordHasher,
} from "../dist/auth/password-hasher.js";

test("Argon2id hashes are salted and never contain plaintext", async () => {
  const hasher = new PasswordHasher();
  const password = "correct horse battery staple 🔐";
  const first = await hasher.hashPassword(password);
  const second = await hasher.hashPassword(password);

  assert.match(
    first,
    new RegExp(
      `^\\$argon2id\\$v=19\\$m=${ARGON2ID_OPTIONS.memoryCost},t=${ARGON2ID_OPTIONS.timeCost},p=${ARGON2ID_OPTIONS.parallelism}\\$`,
    ),
  );
  assert.notEqual(first, second);
  assert.equal(first.includes(password), false);
  assert.equal(second.includes(password), false);
  assert.equal(await hasher.verifyPassword(first, password), true);
  assert.equal(await hasher.verifyPassword(first, "wrong password"), false);
  assert.equal(hasher.passwordNeedsRehash(first), false);
});

test("invalid hashes and unsafe password sizes fail closed", async () => {
  const hasher = new PasswordHasher();

  assert.equal(
    await hasher.verifyPassword("not-an-argon2-hash", "password"),
    false,
  );
  await assert.rejects(hasher.hashPassword(""), RangeError);
  await assert.rejects(
    hasher.hashPassword("a".repeat(MAX_PASSWORD_BYTES + 1)),
    RangeError,
  );
});
