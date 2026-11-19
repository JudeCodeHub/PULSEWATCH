import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import test from "node:test";
import {
  EnvironmentValidationError,
  readApiEnvironment,
  readWebEnvironment,
} from "../dist/server.js";

// Deliberately synthetic credentials for validation/redaction tests only.
const validApi = {
  DATABASE_URL: "postgresql://test:synthetic-password@localhost:5432/test",
  REDIS_URL: "redis://localhost:6379/0",
};

test("API validates required settings and applies defaults without changing input", () => {
  const input = Object.freeze({ ...validApi });
  const config = readApiEnvironment(input);
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 3001);
  assert.equal(config.nodeEnv, "development");
  assert.equal(config.databaseUrl, validApi.DATABASE_URL);
  assert.equal(config.redisUrl, validApi.REDIS_URL);
  assert(Object.isFrozen(config));
  assert.deepEqual(input, validApi);
});

test("missing required API settings report field names only", () => {
  assert.throws(
    () => readApiEnvironment({}),
    (error) => {
      assert(error instanceof EnvironmentValidationError);
      assert.match(error.message, /DATABASE_URL is required/);
      assert.match(error.message, /REDIS_URL is required/);
      return true;
    },
  );
});

test("invalid API settings fail without exposing supplied values", () => {
  const sentinel = "synthetic-private-sentinel";
  for (const [field, value] of [
    ["NODE_ENV", sentinel],
    ["PORT", sentinel],
    ["PORT", "0"],
    ["PORT", "65536"],
    ["PORT", "1.5"],
    ["PORT", "1e3"],
    ["PORT", ""],
    ["HOST", `https://${sentinel}@localhost`],
    ["DATABASE_URL", `https://user:${sentinel}@localhost/db`],
    ["DATABASE_URL", `postgresql://user:${sentinel}@localhost/`],
    ["DATABASE_URL", sentinel],
    ["DATABASE_URL", " "],
    ["REDIS_URL", `redis://user:${sentinel}@localhost/-1`],
    ["REDIS_URL", `https://user:${sentinel}@localhost/0`],
    ["REDIS_URL", `redis://localhost/0#${sentinel}`],
  ]) {
    assert.throws(
      () => readApiEnvironment({ ...validApi, [field]: value }),
      (error) => {
        assert(error instanceof EnvironmentValidationError);
        assert.match(error.message, new RegExp(field));
        assert(!error.stack.includes(sentinel));
        assert.equal(error.cause, undefined);
        return true;
      },
    );
  }
});

test("valid overrides support TLS URLs and IPv6 binding", () => {
  const result = readApiEnvironment({
    NODE_ENV: "production",
    HOST: "::1",
    PORT: "65535",
    DATABASE_URL:
      "postgres://user:synthetic@db.example.test/db?sslmode=require",
    REDIS_URL: "rediss://user:synthetic@queue.example.test/12",
  });
  assert.equal(result.host, "::1");
  assert.equal(result.port, 65535);
  assert.equal(result.nodeEnv, "production");
});

test("web origin rejects missing, credential-bearing and non-origin URLs safely", () => {
  for (const value of [
    undefined,
    "",
    "not-a-url",
    "ftp://example.test",
    "https://user:synthetic-private-sentinel@example.test",
    "https://example.test/path",
    "https://example.test/?token=synthetic-private-sentinel",
    "https://example.test/#synthetic-private-sentinel",
  ]) {
    assert.throws(
      () => readWebEnvironment({ WEB_ORIGIN: value }),
      (error) => {
        assert(error instanceof EnvironmentValidationError);
        assert.match(error.message, /WEB_ORIGIN/);
        assert(!error.stack.includes("synthetic-private-sentinel"));
        return true;
      },
    );
  }
  assert.deepEqual(
    readWebEnvironment({ WEB_ORIGIN: "https://example.test/" }),
    {
      nodeEnv: "development",
      origin: "https://example.test",
    },
  );
});

test("templates parse as valid development configuration and remain local examples", () => {
  const api = parseEnv(
    readFileSync(
      new URL("../../../apps/api/.env.example", import.meta.url),
      "utf8",
    ),
  );
  const web = parseEnv(
    readFileSync(
      new URL("../../../apps/web/.env.example", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    new URL(readApiEnvironment(api).databaseUrl).hostname,
    "127.0.0.1",
  );
  assert.equal(
    new URL(readApiEnvironment(api).databaseUrl).password,
    "replace-with-local-password",
  );
  assert.equal(readWebEnvironment(web).origin, "http://localhost:3000");
});

test("browser conditions block the server subpath but retain public constants", () => {
  const blocked = spawnSync(
    process.execPath,
    [
      "--conditions=browser",
      "--input-type=module",
      "-e",
      'await import("@pulsewatch/config/server")',
    ],
    { encoding: "utf8" },
  );
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/);
  const allowed = spawnSync(
    process.execPath,
    [
      "--conditions=browser",
      "--input-type=module",
      "-e",
      'const config = await import("@pulsewatch/config"); if (Object.keys(config).length !== 3) process.exit(1)',
    ],
    { encoding: "utf8" },
  );
  assert.equal(allowed.status, 0, allowed.stderr);
});
