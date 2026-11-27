import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { runProbeWorker } from "../dist/probe-worker-process.js";
import { readProbeWorkerSettings } from "../dist/worker-settings.js";

const environment = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://worker:synthetic@db.example.test/pulsewatch",
  REDIS_URL: "redis://queue.example.test:6379/0",
  PROBE_WORKER_CONCURRENCY: "12",
};

test("worker verifies dependencies and shuts down cleanly", async () => {
  const signals = new EventEmitter();
  const events = [];
  let resolveRun;
  const running = runProbeWorker({
    environment,
    signals,
    createDatabase: () => ({
      $connect: async () => void events.push("db-connect"),
      $queryRaw: async () => void events.push("db-ready"),
      $disconnect: async () => void events.push("db-close"),
    }),
    createQueue: () => ({
      waitUntilReady: async () => void events.push("redis-ready"),
      close: async () => void events.push("queue-close"),
    }),
    createWorker: (_url, concurrency) => {
      assert.equal(concurrency, 12);
      return {
        waitUntilReady: async () => void events.push("worker-ready"),
        run: () => new Promise((resolve) => void (resolveRun = resolve)),
        close: async () => {
          events.push("worker-close");
          resolveRun();
        },
      };
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  signals.emit("SIGTERM");
  await running;

  assert.deepEqual(events, [
    "db-connect",
    "db-ready",
    "redis-ready",
    "worker-ready",
    "worker-close",
    "queue-close",
    "db-close",
  ]);
  assert.equal(signals.listenerCount("SIGTERM"), 0);
});

test("invalid concurrency fails before creating dependencies", async () => {
  assert.throws(
    () => readProbeWorkerSettings({ PROBE_WORKER_CONCURRENCY: "101" }),
    /PROBE_WORKER_CONCURRENCY/u,
  );
});
