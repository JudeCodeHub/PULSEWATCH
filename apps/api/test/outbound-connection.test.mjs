import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import {
  connectPinnedTarget,
  OutboundPeerError,
} from "../dist/monitors/outbound-connection.js";

class FakeSocket extends EventEmitter {
  destroyed = false;

  constructor(remoteAddress) {
    super();
    this.remoteAddress = remoteAddress;
  }

  connect(event) {
    queueMicrotask(() => this.emit(event));
    return this;
  }

  destroy() {
    this.destroyed = true;
  }
}

const resolver = {
  resolve4: async () => ["8.8.8.8"],
  resolve6: async () => [],
};

test("TLS connection pins a validated address and preserves hostname/SNI", async () => {
  let options;
  const socket = new FakeSocket("8.8.8.8");
  const connection = await connectPinnedTarget(
    new URL("https://API.example.com:443/health"),
    resolver,
    {
      connectTcp: () => assert.fail("unexpected TCP connection"),
      connectTls: (received) => {
        options = received;
        return socket.connect("secureConnect");
      },
    },
  );

  assert.equal(options.host, "8.8.8.8");
  assert.equal(options.servername, "api.example.com");
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(connection.hostHeader, "api.example.com");
  assert.equal(connection.address, "8.8.8.8");
});

test("connection rejects a peer that differs from the pinned DNS answer", async () => {
  const socket = new FakeSocket("1.1.1.1");
  await assert.rejects(
    connectPinnedTarget(new URL("http://api.example.com/"), resolver, {
      connectTcp: () => socket.connect("connect"),
      connectTls: () => assert.fail("unexpected TLS connection"),
    }),
    (error) => error instanceof OutboundPeerError,
  );
  assert.equal(socket.destroyed, true);
});

test("mixed DNS answers are rejected before opening a socket", async () => {
  let connected = false;
  await assert.rejects(
    connectPinnedTarget(
      new URL("https://api.example.com/"),
      {
        resolve4: async () => ["8.8.8.8", "127.0.0.1"],
        resolve6: async () => [],
      },
      {
        connectTcp: () => void (connected = true),
        connectTls: () => void (connected = true),
      },
    ),
  );
  assert.equal(connected, false);
});
