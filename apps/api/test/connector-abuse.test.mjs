import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import {
  ConnectionLimiter,
  OutboundLimitError,
  requestBounded,
} from "../dist/monitors/bounded-request.js";
import { resolvePublicTargetAddresses } from "../dist/monitors/dns-policy.js";
import {
  connectPinnedTarget,
  OutboundPeerError,
} from "../dist/monitors/outbound-connection.js";
import { requestSingleHop } from "../dist/monitors/outbound-request.js";
import { runClassifiedProbe } from "../dist/monitors/probe-outcome.js";
import { canonicalizeMonitorTarget } from "../dist/monitors/monitor-validation.js";

class FakeSocket extends EventEmitter {
  destroyed = false;

  constructor(remoteAddress) {
    super();
    this.remoteAddress = remoteAddress;
  }

  connect(event = "connect") {
    queueMicrotask(() => this.emit(event));
    return this;
  }

  destroy() {
    this.destroyed = true;
  }
}

class FakeRequest extends EventEmitter {
  constructor(onEnd) {
    super();
    this.onEnd = onEnd;
  }

  end() {
    this.onEnd();
  }

  destroy() {}
}

test("mixed DNS and mapped literals are blocked before target I/O", async () => {
  await assert.rejects(
    resolvePublicTargetAddresses("mixed.example.com", {
      resolve4: async () => ["8.8.8.8", "10.0.0.1"],
      resolve6: async () => ["2001:4860:4860::8888"],
    }),
    (error) => error.code === "DNS_NONPUBLIC_ANSWER",
  );
  assert.throws(() =>
    canonicalizeMonitorTarget("http://[::ffff:169.254.169.254]/"),
  );
});

test("peer verification rejects rebinding and destroys the socket", async () => {
  const socket = new FakeSocket("127.0.0.1");
  await assert.rejects(
    connectPinnedTarget(
      new URL("http://api.example.com/"),
      { resolve4: async () => ["8.8.8.8"], resolve6: async () => [] },
      {
        connectTcp: () => socket.connect(),
        connectTls: () => assert.fail("unexpected TLS connection"),
      },
    ),
    (error) => error instanceof OutboundPeerError,
  );
  assert.equal(socket.destroyed, true);
});

test("redirects remain single-hop and request errors clean up sockets", async () => {
  let requests = 0;
  const redirectSocket = new FakeSocket("8.8.8.8");
  const response = await requestSingleHop(
    new URL("https://api.example.com/start"),
    "GET",
    {},
    {
      connect: async () => ({
        socket: redirectSocket,
        address: "8.8.8.8",
        hostHeader: "api.example.com",
        servername: "api.example.com",
      }),
      requestHttp: () => assert.fail("unexpected HTTP request"),
      requestHttps: (_options, onResponse) => {
        requests += 1;
        return new FakeRequest(() =>
          onResponse({
            statusCode: 302,
            headers: { location: "http://10.0.0.1/" },
          }),
        );
      },
    },
  );
  assert.equal(response.statusCode, 302);
  assert.equal(requests, 1);

  const failedSocket = new FakeSocket("8.8.8.8");
  await assert.rejects(
    requestSingleHop(
      new URL("https://api.example.com/"),
      "GET",
      {},
      {
        connect: async () => ({
          socket: failedSocket,
          address: "8.8.8.8",
          hostHeader: "api.example.com",
          servername: "api.example.com",
        }),
        requestHttp: () => assert.fail("unexpected HTTP request"),
        requestHttps: () =>
          new FakeRequest(function () {
            this.emit("error", new Error("synthetic failure"));
          }),
      },
    ),
  );
  assert.equal(failedSocket.destroyed, true);
});

test("absolute deadlines abort work and sanitized outcomes cannot leak secrets", async () => {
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

  const secret = "pw-secret-sentinel";
  const result = await runClassifiedProbe(
    {
      url: "https://api.example.com/",
      method: "GET",
      timeoutMs: 1_000,
      headers: { Authorization: `Bearer ${secret}` },
      acceptedStatusRanges: [{ from: 200, to: 299 }],
    },
    async () => {
      throw new Error(`transport rejected ${secret}`);
    },
  );
  assert.equal(result.safeErrorCode, "WORKER_FAILURE");
  assert.doesNotMatch(JSON.stringify(result), new RegExp(secret));
});
