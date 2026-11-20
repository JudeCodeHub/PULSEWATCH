import assert from "node:assert/strict";
import test from "node:test";

import { AuthThrottleService } from "../dist/auth/auth-throttle.service.js";

test("authentication limits use normalized account and independent IP keys", async () => {
  const calls = [];
  const requests = {
    check: async (...args) => {
      calls.push(args);
      return { allowed: true, retryAfter: 60 };
    },
  };
  const service = new AuthThrottleService(requests);
  await service.enforce("login", " Owner@Example.COM ", "192.0.2.1");
  assert.deepEqual(calls, [
    ["auth:login:account", "owner@example.com", 5],
    ["auth:login:ip", "192.0.2.1", 5],
  ]);
});

test("known and unknown reset attempts receive the same throttle response", async () => {
  const requests = {
    check: async () => ({ allowed: false, retryAfter: 42 }),
  };
  const service = new AuthThrottleService(requests);
  for (const email of ["known@example.com", "missing@example.com"]) {
    await assert.rejects(
      service.enforce("reset", email, "192.0.2.1"),
      (error) =>
        error.getStatus() === 429 &&
        error.getResponse().code === "AUTH_RATE_LIMIT_EXCEEDED" &&
        error.getResponse().retryAfter === 42,
    );
  }
});
