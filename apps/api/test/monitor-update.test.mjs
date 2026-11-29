import assert from "node:assert/strict";
import test from "node:test";
import { plainToInstance } from "class-transformer";
import { parseMonitorVersion } from "../dist/monitors/monitor.controller.js";
import { UpdateMonitorDto } from "../dist/monitors/monitor.dto.js";
import { MonitorService } from "../dist/monitors/monitor.service.js";

test("execution edits increment version and generation and reset streaks", async () => {
  let updateData;
  let stateData;
  let closedInterval;
  let openedInterval;
  const transaction = {
    monitor: {
      findFirst: async () => ({
        version: 4,
        enabled: true,
        intervalSeconds: 60,
        generation: 2,
      }),
      updateMany: async ({ data }) => {
        updateData = data;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({
        id: "monitor-id",
        version: 5,
        generation: 3,
        state: { activeIncidentId: "incident-id" },
      }),
    },
    monitorState: {
      update: async ({ data }) => void (stateData = data),
    },
    monitorConfigurationInterval: {
      updateMany: async (input) => {
        closedInterval = input;
        return { count: 1 };
      },
      create: async (input) => void (openedInterval = input),
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new MonitorService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const result = await service.update(
    "workspace-id",
    "monitor-id",
    "member-id",
    4,
    plainToInstance(UpdateMonitorDto, { timeoutMs: 12_000 }),
    "request-id",
  );
  assert.deepEqual(updateData.version, { increment: 1 });
  assert.deepEqual(updateData.generation, { increment: 1 });
  assert.deepEqual(stateData, { failureStreak: 0, recoveryStreak: 0 });
  assert.equal("activeIncidentId" in stateData, false);
  assert.equal(result.state.activeIncidentId, "incident-id");
  assert.equal(result.version, 5);
  assert.equal(closedInterval.data.effectiveTo instanceof Date, true);
  assert.equal(openedInterval.data.generation, 3);
  assert.equal(openedInterval.data.intervalSeconds, 60);
  assert.equal(openedInterval.data.paused, false);
});

test("display edits preserve generation and stale versions return conflict", async () => {
  let updateData;
  const transaction = {
    monitor: {
      findFirst: async () => ({
        version: 2,
        enabled: true,
        intervalSeconds: 60,
        generation: 1,
      }),
      updateMany: async ({ data }) => {
        updateData = data;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ id: "monitor-id", version: 3 }),
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new MonitorService({
    db: { $transaction: async (work) => work(transaction) },
  });
  await service.update(
    "workspace-id",
    "monitor-id",
    "member-id",
    2,
    plainToInstance(UpdateMonitorDto, { name: "Renamed" }),
    "request-id",
  );
  assert.equal("generation" in updateData, false);

  await assert.rejects(
    service.update(
      "workspace-id",
      "monitor-id",
      "member-id",
      1,
      plainToInstance(UpdateMonitorDto, { name: "Stale" }),
      "request-id",
    ),
    (error) =>
      error.getStatus() === 409 &&
      error.getResponse().code === "MONITOR_VERSION_CONFLICT",
  );
});

test("If-Match accepts strong numeric configuration versions", () => {
  assert.equal(parseMonitorVersion('"12"'), 12);
  for (const value of [undefined, "12", 'W/"12"', '"0"']) {
    assert.throws(
      () => parseMonitorVersion(value),
      (error) => error.getStatus() === 400,
    );
  }
});
