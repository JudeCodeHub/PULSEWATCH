import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../dist/app.js";

async function startApi(context) {
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  context.after(() => app.close());
  const address = app.getHttpServer().address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

test("sample endpoint pages deterministically with opaque cursors", async (context) => {
  const origin = await startApi(context);
  const firstResponse = await fetch(`${origin}/api/v1/examples/items?limit=2`);
  const first = await firstResponse.json();

  assert.equal(firstResponse.status, 200);
  assert.deepEqual(
    first.items.map((item) => item.id),
    ["item-001", "item-002"],
  );
  assert.equal(typeof first.pageInfo.nextCursor, "string");

  const repeated = await (
    await fetch(`${origin}/api/v1/examples/items?limit=2`)
  ).json();
  assert.deepEqual(repeated, first);

  const secondResponse = await fetch(
    `${origin}/api/v1/examples/items?limit=2&cursor=${encodeURIComponent(first.pageInfo.nextCursor)}`,
  );
  const second = await secondResponse.json();
  assert.deepEqual(
    second.items.map((item) => item.id),
    ["item-003", "item-004"],
  );
});

test("OpenAPI documents pagination errors and session authentication", async (context) => {
  const origin = await startApi(context);
  const response = await fetch(`${origin}/docs/openapi.json`);
  const document = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(document.components.securitySchemes.pulsewatch_session, {
    type: "apiKey",
    in: "cookie",
    name: "pulsewatch_session",
    description:
      "Opaque server-side session token. Browsers receive it as a Secure, HttpOnly, SameSite cookie.",
  });
  assert.ok(document.components.schemas.ApiErrorResponseDto);
  assert.ok(document.paths["/api/v1/examples/items"].get.responses["422"]);
});
