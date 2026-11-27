import assert from "node:assert/strict";
import test from "node:test";
import { executeProbe } from "../dist/monitors/probe-executor.js";

test("GET probe returns only safe status and monotonic duration metadata", async () => {
  const times = [1_000_000_000n, 1_125_400_000n];
  let received;
  const result = await executeProbe(
    {
      url: "HTTPS://API.Example.com:443/health?q=ready",
      method: "GET",
      timeoutMs: 5_000,
      headers: { Authorization: "Bearer secret" },
    },
    {
      monotonicNow: () => times.shift(),
      request: async (target, method, timeoutMs, headers) => {
        received = { target: target.toString(), method, timeoutMs, headers };
        return {
          statusCode: 204,
          bodyBytes: 65_536,
          bodyTruncated: true,
          headers: { authorization: "must-not-escape" },
          body: "must-not-escape",
        };
      },
    },
  );

  assert.deepEqual(result, { statusCode: 204, durationMs: 125 });
  assert.deepEqual(Object.keys(result).sort(), ["durationMs", "statusCode"]);
  assert.equal(received.target, "https://api.example.com/health?q=ready");
  assert.equal(received.method, "GET");
  assert.equal(received.headers.authorization, "Bearer secret");
});

test("HEAD probe uses the same bounded safe execution path", async () => {
  let method;
  const result = await executeProbe(
    {
      url: "https://api.example.com/health",
      method: "HEAD",
      timeoutMs: 1_000,
    },
    {
      monotonicNow: () => 5n,
      request: async (_target, receivedMethod) => {
        method = receivedMethod;
        return { statusCode: 200, bodyBytes: 0, bodyTruncated: false };
      },
    },
  );
  assert.equal(method, "HEAD");
  assert.equal(result.statusCode, 200);
});
