import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

test("compiled API exits before Nest startup when required settings are missing", () => {
  const result = spawnSync(process.execPath, ["dist/main.js"], {
    encoding: "utf8",
    timeout: 5000,
    env: { ...process.env, NODE_ENV: "test", DATABASE_URL: "", REDIS_URL: "" },
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /DATABASE_URL is required/);
  assert.match(result.stderr, /REDIS_URL is required/);
  assert(!result.stdout.includes("Starting Nest application"));
});

test("compiled API startup errors never echo invalid credential-bearing values", () => {
  const sentinel = "synthetic-startup-private-sentinel";
  const result = spawnSync(process.execPath, ["dist/main.js"], {
    encoding: "utf8",
    timeout: 5000,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: sentinel,
      HOST: `https://user:${sentinel}@localhost`,
      DATABASE_URL: `https://user:${sentinel}@localhost/db`,
      REDIS_URL: `https://user:${sentinel}@localhost/0`,
    },
  });
  assert.equal(result.status, 1);
  const output = result.stdout + result.stderr;
  for (const field of ["PORT", "HOST", "DATABASE_URL", "REDIS_URL"]) {
    assert(output.includes(field));
  }
  assert(!output.includes(sentinel));
  assert(!output.includes("Starting Nest application"));
});

test("API loads its colocated environment file and process settings take precedence", () => {
  const directory = mkdtempSync(join(tmpdir(), "pulsewatch-api-env-"));
  try {
    cpSync("dist", join(directory, "dist"), { recursive: true });
    symlinkSync(
      resolve("node_modules"),
      join(directory, "node_modules"),
      "dir",
    );
    writeFileSync(join(directory, "package.json"), '{"type":"module"}');
    cpSync(".env.example", join(directory, ".env"));
    const run = () =>
      spawnSync(process.execPath, [join(directory, "dist/main.js")], {
        encoding: "utf8",
        timeout: 5000,
        env: { NODE_ENV: "test", PORT: "invalid-test-port" },
      });
    const loaded = run();
    assert.equal(loaded.status, 1);
    assert.match(loaded.stderr, /PORT must be an integer/);
    assert(!loaded.stderr.includes("DATABASE_URL"));
    assert(!loaded.stderr.includes("REDIS_URL"));
    assert(!loaded.stderr.includes("invalid-test-port"));
    // Turn the file into an unreadable-as-file directory; startup must stay generic.
    rmSync(join(directory, ".env"));
    symlinkSync(join(directory, "dist"), join(directory, ".env"), "dir");
    const unreadable = run();
    assert.equal(unreadable.status, 1);
    assert.equal(
      unreadable.stderr.trim(),
      "API startup failed. Check service configuration and availability.",
    );
    assert(!unreadable.stderr.includes(directory));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
