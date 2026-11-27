import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { runScheduler } from "../dist/scheduler-process.js";

const environment = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://scheduler:synthetic@db.example.test/pulsewatch",
  REDIS_URL: "redis://queue.example.test:6379/0",
};

test("standalone scheduler validates config and disconnects on SIGTERM", async () => {
  const signals = new EventEmitter();
  const events = [];
  const running = runScheduler({
    environment,
    signals,
    createDatabase: (connectionString) => ({
      $connect: async () => void events.push(["connect", connectionString]),
      $disconnect: async () => void events.push(["disconnect"]),
    }),
    log: (message) => events.push(["log", message]),
  });
  await new Promise((resolve) => setImmediate(resolve));
  signals.emit("SIGTERM");
  await running;

  assert.equal(events[0][0], "connect");
  assert.match(events[0][1], /^postgresql:\/\//u);
  assert.deepEqual(events.at(-2), ["disconnect"]);
  assert.deepEqual(events.at(-1), ["log", "PulseWatch scheduler stopped."]);
  assert.equal(signals.listenerCount("SIGINT"), 0);
  assert.equal(signals.listenerCount("SIGTERM"), 0);
});

test("invalid configuration prevents scheduler resource creation", async () => {
  let created = false;
  await assert.rejects(
    runScheduler({
      environment: {},
      signals: new EventEmitter(),
      createDatabase: () => {
        created = true;
        return { $connect: async () => {}, $disconnect: async () => {} };
      },
    }),
    /Invalid environment configuration/u,
  );
  assert.equal(created, false);
});
