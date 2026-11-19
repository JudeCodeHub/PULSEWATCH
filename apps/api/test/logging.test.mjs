import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../dist/app.js";
import {
  redactLogValue,
  StructuredLogger,
} from "../dist/common/structured-logger.js";

test("structured redaction removes tokens, headers, and query values", () => {
  const redacted = redactLogValue({
    authorization: "Bearer header-secret",
    cookie: "pulsewatch_session=cookie-secret",
    destinationSecret: "destination-secret",
    query: "token=query-secret&email=private@example.com",
    url: "https://example.test/check?token=url-secret&region=private",
  });
  const serialized = JSON.stringify(redacted);

  for (const secret of [
    "header-secret",
    "cookie-secret",
    "destination-secret",
    "query-secret",
    "private@example.com",
    "url-secret",
    "region=private",
  ]) {
    assert.equal(serialized.includes(secret), false);
  }
  assert.match(serialized, /\[REDACTED\]/);
});

test("HTTP logs carry the request ID without header or query secrets", async (context) => {
  const lines = [];
  const logger = new StructuredLogger((line) => lines.push(JSON.parse(line)));
  const app = await createApp({ logger });
  await app.listen(0, "127.0.0.1");
  context.after(() => app.close());
  lines.length = 0;

  const address = app.getHttpServer().address();
  assert.ok(address && typeof address === "object");
  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/v1?token=query-secret`,
    {
      headers: {
        authorization: "Bearer header-secret",
        cookie: "pulsewatch_session=cookie-secret",
        "x-request-id": "pw020-request",
      },
    },
  );
  assert.equal(response.status, 200);

  const started = lines.find(
    (entry) => entry.message?.event === "http.request.started",
  );
  const completed = lines.find(
    (entry) => entry.message?.event === "http.request.completed",
  );
  assert.equal(started.message.requestId, "pw020-request");
  assert.equal(completed.message.requestId, "pw020-request");
  assert.equal(started.message.path, "/api/v1");
  assert.equal(started.message.query, "[REDACTED]");
  assert.equal(started.message.headers.authorization, "[REDACTED]");
  assert.equal(started.message.headers.cookie, "[REDACTED]");

  const serialized = JSON.stringify(lines);
  assert.doesNotMatch(serialized, /header-secret|cookie-secret|query-secret/);
});
