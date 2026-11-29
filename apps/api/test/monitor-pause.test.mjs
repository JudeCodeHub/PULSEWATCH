import assert from "node:assert/strict";
import test from "node:test";
import { MonitorService } from "../dist/monitors/monitor.service.js";

function serviceAndWrites() {
  const writes = {};
  const transaction = {
    monitor: {
      findFirst: async () => ({
        id: "monitor-id",
        version: 1,
        generation: 1,
        intervalSeconds: 60,
      }),
      updateMany: async ({ data }) => {
        writes.monitor = data;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({
        id: "monitor-id",
        version: 2,
        generation: 2,
        state: { activeIncidentId: "incident-id" },
      }),
    },
    monitorState: {
      update: async ({ data }) => void (writes.state = data),
    },
    monitorConfigurationInterval: {
      updateMany: async ({ data }) => {
        writes.closedInterval = data;
        return { count: 1 };
      },
      create: async ({ data }) => void (writes.openedInterval = data),
    },
    auditLog: {
      create: async ({ data }) => {
        writes.audit = data;
        return { id: "audit-id" };
      },
    },
  };
  return {
    writes,
    service: new MonitorService({
      db: { $transaction: async (work) => work(transaction) },
    }),
  };
}

test("pause stops scheduling and resets streaks without resolving incidents", async () => {
  const { service, writes } = serviceAndWrites();
  const result = await service.setPaused(
    "workspace-id",
    "monitor-id",
    "member-id",
    1,
    true,
    "request-id",
  );
  assert.equal(writes.monitor.enabled, false);
  assert.equal(writes.monitor.nextDueAt, null);
  assert.deepEqual(writes.monitor.generation, { increment: 1 });
  assert.deepEqual(writes.state, {
    health: "PAUSED",
    failureStreak: 0,
    recoveryStreak: 0,
  });
  assert.equal(result.state.activeIncidentId, "incident-id");
  assert.equal(writes.audit.action, "monitor.paused");
  assert.equal(writes.openedInterval.paused, true);
  assert.equal(writes.openedInterval.generation, 2);
});

test("resume requires fresh observations and schedules a prompt run", async () => {
  const { service, writes } = serviceAndWrites();
  const now = new Date("2026-11-26T00:00:00.000Z");
  await service.setPaused(
    "workspace-id",
    "monitor-id",
    "member-id",
    1,
    false,
    "request-id",
    now,
  );
  assert.equal(writes.monitor.enabled, true);
  assert.equal(writes.monitor.nextDueAt, now);
  assert.equal(writes.state.health, "PENDING");
  assert.equal(writes.audit.action, "monitor.resumed");
  assert.equal(writes.closedInterval.effectiveTo, now);
  assert.equal(writes.openedInterval.effectiveFrom, now);
  assert.equal(writes.openedInterval.paused, false);
});
