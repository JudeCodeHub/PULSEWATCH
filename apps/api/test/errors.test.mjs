import assert from "node:assert/strict";
import test from "node:test";

import { IsString } from "class-validator";

import { createApp } from "../dist/app.js";
import { createApiValidationPipe } from "../dist/common/validation.js";

class WriteDto {}
IsString()(WriteDto.prototype, "name");

test("unknown write fields fail with safe field errors", async () => {
  const pipe = createApiValidationPipe();

  await assert.rejects(
    pipe.transform(
      { name: "valid", unexpected: "must fail" },
      { type: "body", metatype: WriteDto },
    ),
    (error) => {
      assert.equal(error.getStatus(), 422);
      assert.deepEqual(error.getResponse(), {
        code: "VALIDATION_FAILED",
        message: "Request validation failed.",
        fieldErrors: { unexpected: ["is not allowed"] },
      });
      return true;
    },
  );
});

test("HTTP errors use request IDs and never expose stacks", async (context) => {
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  context.after(() => app.close());

  const address = app.getHttpServer().address();
  assert.ok(address && typeof address === "object");
  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/v1/missing`,
    { headers: { "x-request-id": "pw018-request" } },
  );
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("x-request-id"), "pw018-request");
  assert.deepEqual(body, {
    code: "NOT_FOUND",
    message: "Resource not found.",
    requestId: "pw018-request",
  });
  assert.equal("stack" in body, false);
});
