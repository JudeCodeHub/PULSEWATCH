import assert from "node:assert/strict";
import test from "node:test";
import { sendWebhookSafely } from "../dist/alerts/webhook-connector.js";

test("webhook attempts use one bounded HTTPS POST without following redirects", async () => {
  const calls = [];
  const dependency = {
    request: async (target, method, timeoutMs, headers, body) => {
      calls.push({ target, method, timeoutMs, headers, body });
      return { statusCode: 302, bodyBytes: 0, bodyTruncated: false };
    },
  };
  const result = await sendWebhookSafely(
    {
      url: "https://hooks.example.com/events",
      rawBody: Buffer.from('{"event":1}'),
      headers: { "x-pulsewatch-signature": "v1=abc" },
      timeoutMs: 10_000,
    },
    dependency,
  );
  assert.equal(result.statusCode, 302);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target.href, "https://hooks.example.com/events");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body.toString(), '{"event":1}');
});

test("every webhook attempt re-enters the safe connector", async () => {
  let validations = 0;
  const dependency = {
    request: async () => {
      validations += 1;
      return { statusCode: 204, bodyBytes: 0, bodyTruncated: false };
    },
  };
  const input = {
    url: "https://hooks.example.com/events",
    rawBody: Buffer.from("{}"),
    headers: {},
    timeoutMs: 10_000,
  };
  await sendWebhookSafely(input, dependency);
  await sendWebhookSafely(input, dependency);
  assert.equal(validations, 2);
});

test("private, credentialed, non-HTTPS, and unsafe-port webhooks are blocked", async () => {
  for (const url of [
    "https://127.0.0.1/events",
    "https://user:pass@hooks.example.com/events",
    "http://hooks.example.com/events",
    "https://hooks.example.com:8443/events",
  ]) {
    await assert.rejects(
      sendWebhookSafely({
        url,
        rawBody: Buffer.from("{}"),
        headers: {},
        timeoutMs: 10_000,
      }),
    );
  }
});
