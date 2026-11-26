import assert from "node:assert/strict";
import test from "node:test";
import {
  HeaderPolicyError,
  MAX_OUTBOUND_HEADER_BYTES,
  normalizeOutboundHeaders,
} from "../dist/monitors/header-policy.js";

test("allowed authorization is preserved for encrypted secret storage", () => {
  const headers = normalizeOutboundHeaders({
    Authorization: "Bearer secret-value",
    "X-API-Version": "2026-11-26",
  });
  assert.equal(headers.authorization, "Bearer secret-value");
  assert.equal(headers["x-api-version"], "2026-11-26");
});

test("prohibited, forwarding, and injection headers are rejected", () => {
  for (const headers of [
    { Host: "internal" },
    { Cookie: "session=secret" },
    { "Proxy-Authorization": "secret" },
    { Forwarded: "for=127.0.0.1" },
    { "X-Forwarded-For": "127.0.0.1" },
    { Connection: "keep-alive" },
    { "X-Safe": "value\r\nInjected: true" },
    { "Bad Header": "value" },
  ]) {
    assert.throws(() => normalizeOutboundHeaders(headers), HeaderPolicyError);
  }
});

test("header count and total bytes are bounded", () => {
  assert.throws(
    () =>
      normalizeOutboundHeaders(
        Object.fromEntries(
          Array.from({ length: 21 }, (_, index) => [`X-${index}`, "value"]),
        ),
      ),
    (error) => error.code === "TOO_MANY_HEADERS",
  );
  assert.throws(
    () =>
      normalizeOutboundHeaders({
        "X-Large": "x".repeat(MAX_OUTBOUND_HEADER_BYTES),
      }),
    (error) => error.code === "HEADERS_TOO_LARGE",
  );
});
