import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../dist/app.js";

test("API serves versioned metadata and rejects unversioned routes", async () => {
  const app = await createApp();
  app.useLogger(false);
  try {
    await app.listen(0, "127.0.0.1");
    const origin = await app.getUrl();
    const response = await fetch(`${origin}/api/v1`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.deepEqual(await response.json(), {
      name: "PulseWatch API",
      version: "v1",
    });

    for (const route of ["/", "/api", "/api/v2", "/api/v1/monitors"]) {
      const missing = await fetch(`${origin}${route}`);
      assert.equal(missing.status, 404, route);
    }
  } finally {
    await app.close();
  }
});
