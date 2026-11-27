import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { requestSingleHop } from "../dist/monitors/outbound-request.js";

class FakeRequest extends EventEmitter {
  constructor(onEnd) {
    super();
    this.onEnd = onEnd;
  }

  end() {
    this.onEnd();
  }
}

test("redirect responses are returned without requesting their Location", async () => {
  const requests = [];
  const socket = { destroy() {} };
  const requestHttps = (options, onResponse) => {
    requests.push(options);
    return new FakeRequest(() =>
      onResponse({
        statusCode: 302,
        headers: { location: "http://127.0.0.1/" },
      }),
    );
  };

  const response = await requestSingleHop(
    new URL("https://api.example.com/start"),
    "GET",
    {},
    {
      connect: async () => ({
        socket,
        address: "8.8.8.8",
        hostHeader: "api.example.com",
        servername: "api.example.com",
      }),
      requestHttp: () => assert.fail("unexpected HTTP request"),
      requestHttps,
    },
  );

  assert.equal(response.statusCode, 302);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/start");
});

test("proxy environment variables cannot alter the direct pinned request", async () => {
  const previousProxy = process.env.HTTPS_PROXY;
  process.env.HTTPS_PROXY = "http://127.0.0.1:8080";
  let options;
  const socket = { destroy() {} };
  try {
    await requestSingleHop(
      new URL("https://api.example.com:443/health?q=1"),
      "HEAD",
      {},
      {
        connect: async () => ({
          socket,
          address: "8.8.8.8",
          hostHeader: "api.example.com",
          servername: "api.example.com",
        }),
        requestHttp: () => assert.fail("unexpected HTTP request"),
        requestHttps: (received, onResponse) => {
          options = received;
          return new FakeRequest(() =>
            onResponse({ statusCode: 200, headers: {} }),
          );
        },
      },
    );
  } finally {
    if (previousProxy === undefined) delete process.env.HTTPS_PROXY;
    else process.env.HTTPS_PROXY = previousProxy;
  }

  assert.equal(options.hostname, "api.example.com");
  assert.equal(options.path, "/health?q=1");
  assert.equal(options.agent, false);
  assert.equal(options.headers.host, "api.example.com");
  assert.equal(options.createConnection(), socket);
});
