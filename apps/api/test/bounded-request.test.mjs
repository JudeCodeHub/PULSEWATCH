import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import {
  ConnectionLimiter,
  MAX_RESPONSE_BODY_BYTES,
  MAX_RESPONSE_HEADER_BYTES,
  OutboundLimitError,
  requestBounded,
} from "../dist/monitors/bounded-request.js";

function response(chunks, statusCode = 200) {
  const stream = Readable.from(chunks);
  stream.statusCode = statusCode;
  return stream;
}

test("response headers and body processing are bounded", async () => {
  let receivedHeaderLimit;
  const result = await requestBounded(
    new URL("https://api.example.com/"),
    "GET",
    1_000,
    {},
    {
      limiter: new ConnectionLimiter(1),
      request: async (_target, _method, _headers, _signal, maxHeaderSize) => {
        receivedHeaderLimit = maxHeaderSize;
        return response([Buffer.alloc(MAX_RESPONSE_BODY_BYTES + 1)]);
      },
    },
  );

  assert.equal(receivedHeaderLimit, MAX_RESPONSE_HEADER_BYTES);
  assert.equal(result.bodyBytes, MAX_RESPONSE_BODY_BYTES);
  assert.equal(result.bodyTruncated, true);
});

test("one absolute deadline includes connection and response handling", async () => {
  let aborted = false;
  await assert.rejects(
    requestBounded(
      new URL("https://api.example.com/"),
      "GET",
      10,
      {},
      {
        limiter: new ConnectionLimiter(1),
        request: async (_target, _method, _headers, signal) => {
          signal.addEventListener("abort", () => void (aborted = true));
          return new Promise(() => {});
        },
      },
    ),
    (error) => error instanceof OutboundLimitError,
  );
  assert.equal(aborted, true);
});

test("connection limiter does not exceed its configured capacity", async () => {
  const limiter = new ConnectionLimiter(1);
  const releaseFirst = await limiter.acquire();
  let secondAcquired = false;
  const second = limiter.acquire().then((release) => {
    secondAcquired = true;
    release();
  });
  await Promise.resolve();
  assert.equal(secondAcquired, false);
  releaseFirst();
  await second;
  assert.equal(secondAcquired, true);
});
