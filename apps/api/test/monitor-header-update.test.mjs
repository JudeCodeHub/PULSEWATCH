import assert from "node:assert/strict";
import test from "node:test";
import { plainToInstance } from "class-transformer";
import { UpdateMonitorDto } from "../dist/monitors/monitor.dto.js";
import { MonitorService } from "../dist/monitors/monitor.service.js";

const key = Buffer.alloc(32, 9).toString("base64");
process.env.MONITOR_SECRET_ACTIVE_VERSION = "1";
process.env.MONITOR_SECRET_KEYS = JSON.stringify({ 1: key });

function serviceAndWrites() {
  const writes = [];
  const transaction = {
    monitor: {
      findFirst: async () => ({
        version: 1,
        enabled: true,
        intervalSeconds: 60,
        generation: 1,
      }),
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: "monitor-id", version: 2 }),
    },
    monitorState: { update: async () => ({ monitorId: "monitor-id" }) },
    monitorConfigurationInterval: {
      updateMany: async () => ({ count: 1 }),
      create: async () => ({ id: "interval-id" }),
    },
    monitorSecret: {
      upsert: async (input) =>
        void writes.push({ operation: "replace", input }),
      deleteMany: async (input) =>
        void writes.push({ operation: "remove", input }),
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  return {
    writes,
    service: new MonitorService({
      db: { $transaction: async (work) => work(transaction) },
    }),
  };
}

async function update(service, input) {
  return service.update(
    "workspace-id",
    "monitor-id",
    "member-id",
    1,
    plainToInstance(UpdateMonitorDto, input),
    "request-id",
  );
}

test("omitted headers remain unchanged", async () => {
  const { service, writes } = serviceAndWrites();
  const result = await update(service, { name: "Renamed" });
  assert.deepEqual(writes, []);
  assert.equal("headers" in result, false);
});

test("explicit headers replace encrypted secret without returning plaintext", async () => {
  const { service, writes } = serviceAndWrites();
  const result = await update(service, {
    headers: { Authorization: "Bearer replacement" },
  });
  assert.equal(writes[0].operation, "replace");
  assert.equal(writes[0].input.update.keyVersion, 1);
  assert.doesNotMatch(
    Buffer.from(writes[0].input.update.encryptedHeaders).toString("utf8"),
    /replacement/,
  );
  assert.equal("headers" in result, false);
});

test("null or empty headers remove the stored secret", async () => {
  for (const headers of [null, {}]) {
    const { service, writes } = serviceAndWrites();
    await update(service, { headers });
    assert.deepEqual(writes, [
      { operation: "remove", input: { where: { monitorId: "monitor-id" } } },
    ]);
  }
});
