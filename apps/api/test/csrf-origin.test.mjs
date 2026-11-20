import assert from "node:assert/strict";
import test from "node:test";

import {
  configuredWebOrigin,
  isRequestOriginAllowed,
} from "../dist/common/csrf-origin.js";

const request = (method, path, headers = {}) => ({
  method,
  originalUrl: path,
  headers,
});

test("unsafe requests require the configured same origin", () => {
  const expected = "https://pulsewatch.example";
  assert.equal(
    isRequestOriginAllowed(
      request("POST", "/api/v1/auth/logout", { origin: expected }),
      expected,
    ),
    true,
  );
  assert.equal(
    isRequestOriginAllowed(
      request("POST", "/api/v1/auth/logout", {
        origin: "https://attacker.example",
      }),
      expected,
    ),
    false,
  );
  assert.equal(
    isRequestOriginAllowed(
      request("DELETE", "/api/v1/auth/sessions/id", {
        "sec-fetch-site": "cross-site",
      }),
      expected,
    ),
    false,
  );
  assert.equal(
    isRequestOriginAllowed(request("POST", "/api/v1/auth/logout"), expected),
    false,
  );
});

test("safe methods and explicit public auth flows remain available", () => {
  const expected = "https://pulsewatch.example";
  assert.equal(
    isRequestOriginAllowed(request("GET", "/api/v1/auth/session"), expected),
    true,
  );
  assert.equal(
    isRequestOriginAllowed(request("POST", "/api/v1/auth/login"), expected),
    true,
  );
  assert.equal(
    isRequestOriginAllowed(
      request("POST", "/api/v1/auth/login", {
        origin: "https://attacker.example",
      }),
      expected,
    ),
    false,
  );
  assert.equal(
    configuredWebOrigin({ NODE_ENV: "development" }),
    "http://localhost:3000",
  );
  assert.throws(
    () => configuredWebOrigin({ NODE_ENV: "production" }),
    /WEB_ORIGIN is required/,
  );
});
