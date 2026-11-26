import assert from "node:assert/strict";
import test from "node:test";
import { plainToInstance } from "class-transformer";
import { CreateMonitorDto } from "../dist/monitors/monitor.dto.js";
import { MonitorService } from "../dist/monitors/monitor.service.js";

function serviceWithCount(count) {
  const writes = [];
  const transaction = {
    $executeRaw: async () => void writes.push("lock"),
    membership: { findFirst: async () => ({ userId: "member-id" }) },
    monitor: {
      count: async () => count,
      create: async ({ data }) => {
        writes.push("monitor");
        return { ...data, createdAt: new Date() };
      },
    },
    monitorState: {
      create: async () => void writes.push("state"),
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

test("verified members create monitor and initial state atomically", async () => {
  const { service, writes } = serviceWithCount(49);
  const input = plainToInstance(CreateMonitorDto, {
    name: "API health",
    url: "https://api.example.com/health",
    intervalSeconds: 60,
  });
  const monitor = await service.create(
    "workspace-id",
    "member-id",
    input,
    "request-id",
  );
  assert.deepEqual(writes, ["lock", "monitor", "state"]);
  assert.equal(monitor.hasCustomHeaders, false);
  assert.equal(monitor.nextDueAt instanceof Date, true);
});

test("transactional quota rejects the fifty-first active monitor", async () => {
  const { service, writes } = serviceWithCount(50);
  const input = plainToInstance(CreateMonitorDto, {
    name: "API health",
    url: "https://api.example.com/health",
    intervalSeconds: 60,
  });
  await assert.rejects(
    service.create("workspace-id", "member-id", input, "request-id"),
    (error) =>
      error.getStatus() === 409 &&
      error.getResponse().code === "WORKSPACE_MONITOR_LIMIT_REACHED",
  );
  assert.deepEqual(writes, ["lock"]);
});
