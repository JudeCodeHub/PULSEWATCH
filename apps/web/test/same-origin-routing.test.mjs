import assert from "node:assert/strict";
import test from "node:test";

test("Next routes browser /api requests through the same origin", async () => {
  process.env.WEB_ORIGIN = "https://pulsewatch.example";
  process.env.API_INTERNAL_ORIGIN = "http://api.internal:3001";
  const config = (await import("../next.config.mjs?test=same-origin")).default;
  assert.deepEqual(await config.rewrites(), [
    {
      source: "/api/:path*",
      destination: "http://api.internal:3001/api/:path*",
    },
  ]);
});
