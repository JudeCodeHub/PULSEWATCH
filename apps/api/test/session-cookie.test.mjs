import assert from "node:assert/strict";
import test from "node:test";

import {
  clearSessionCookieOptions,
  sessionCookieOptions,
} from "../dist/auth/session-cookie.js";

test("session cookies are secure in production and clear with matching scope", () => {
  const production = sessionCookieOptions("production");
  assert.equal(production.httpOnly, true);
  assert.equal(production.secure, true);
  assert.equal(production.sameSite, "lax");
  assert.equal(production.path, "/");
  assert.equal(sessionCookieOptions("development").secure, false);
  assert.deepEqual(clearSessionCookieOptions("production"), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
  });
});
