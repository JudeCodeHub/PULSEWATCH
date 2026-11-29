import assert from "node:assert/strict";
import test from "node:test";
import { MonitorService } from "../dist/monitors/monitor.service.js";

test("monitor deletion tombstones identity and invalidates queued execution", async () => {
  const writes = {};
  const transaction = {
    monitor: {
      updateMany: async ({ data }) => {
        writes.monitor = data;
        return { count: 1 };
      },
    },
    monitorSecret: {
      deleteMany: async ({ where }) => void (writes.secret = where),
    },
    monitorState: {
      update: async ({ data }) => void (writes.state = data),
    },
    monitorConfigurationInterval: {
      updateMany: async (input) => {
        writes.configurationInterval = input;
        return { count: 1 };
      },
    },
    auditLog: {
      create: async ({ data }) => void (writes.audit = data),
    },
  };
  const service = new MonitorService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const now = new Date("2026-11-27T00:00:00.000Z");

  await service.tombstone(
    "workspace-id",
    "monitor-id",
    "member-id",
    1,
    "request-id",
    now,
  );

  assert.equal(writes.monitor.deletedAt, now);
  assert.equal(writes.monitor.enabled, false);
  assert.equal(writes.monitor.nextDueAt, null);
  assert.deepEqual(writes.monitor.generation, { increment: 1 });
  assert.equal(writes.monitor.name, "Deleted monitor");
  assert.equal(writes.monitor.url, "https://deleted.invalid");
  assert.deepEqual(writes.secret, { monitorId: "monitor-id" });
  assert.equal(writes.state.health, "PAUSED");
  assert.equal(writes.audit.action, "monitor.deleted");
  assert.equal(writes.audit.resourceId, "monitor-id");
  assert.equal(writes.configurationInterval.data.effectiveTo, now);
});
