import assert from "node:assert/strict";
import test from "node:test";

import {
  checkRedisLimit,
  claimRedisCooldown,
  RequestThrottleService,
} from "../dist/common/request-throttle.service.js";

test("Redis limits reject excess requests and recover after key expiry", async () => {
  const results = [
    [1, 60_000],
    [3, 12_500],
    [1, 60_000],
  ];
  const redis = { eval: async () => results.shift() };

  assert.deepEqual(await checkRedisLimit(redis, "read-key", 2), {
    allowed: true,
    retryAfter: 60,
  });
  assert.deepEqual(await checkRedisLimit(redis, "read-key", 2), {
    allowed: false,
    retryAfter: 13,
  });
  assert.deepEqual(await checkRedisLimit(redis, "read-key", 2), {
    allowed: true,
    retryAfter: 60,
  });
});

test("Redis cooldown allows one action until its TTL expires", async () => {
  const results = [
    [1, 30_000],
    [0, 12_001],
  ];
  const redis = { eval: async () => results.shift() };
  assert.deepEqual(await claimRedisCooldown(redis, "monitor", 30_000), {
    allowed: true,
    retryAfter: 30,
  });
  assert.deepEqual(await claimRedisCooldown(redis, "monitor", 30_000), {
    allowed: false,
    retryAfter: 13,
  });
});

test("throttled requests return 429 with Retry-After", async () => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.REDIS_URL = "redis://127.0.0.1:6379/0";
  const service = new RequestThrottleService();
  service.redis = { status: "ready", eval: async () => [2, 4_100] };
  service.limits = { read: 1, write: 1 };
  const result = { headers: {}, status: undefined, body: undefined };
  const response = {
    setHeader: (name, value) => (result.headers[name] = value),
    status: (code) => {
      result.status = code;
      return response;
    },
    json: (body) => (result.body = body),
  };
  let nextCalled = false;
  await service.middleware()(
    {
      method: "POST",
      ip: "127.0.0.1",
      socket: {},
      requestId: "request-id",
    },
    response,
    () => (nextCalled = true),
  );
  assert.equal(result.status, 429);
  assert.equal(result.headers["Retry-After"], "5");
  assert.equal(result.body.code, "RATE_LIMIT_EXCEEDED");
  assert.equal(nextCalled, false);
  service.redis.quit = async () => "OK";
  await service.onApplicationShutdown();
});
