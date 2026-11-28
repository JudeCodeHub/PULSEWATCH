import assert from "node:assert/strict";
import test from "node:test";
import { MaintenanceService } from "../dist/maintenance/maintenance.service.js";

const workspaceId = "22222222-2222-4222-8222-222222222222";
const monitorId = "33333333-3333-4333-8333-333333333333";

function windowRow(id = "44444444-4444-4444-8444-444444444444") {
  return {
    id,
    workspaceId,
    title: "Database maintenance",
    description: "Planned upgrade",
    startsAt: new Date("2026-12-01T01:00:00.000Z"),
    endsAt: new Date("2026-12-01T02:00:00.000Z"),
    cancelledAt: null,
    version: 1,
    monitors: { length: 0 },
  };
}

test("creation validates tenant monitors and writes an audit event", async () => {
  const writes = { maintenance: null, audit: null };
  const transaction = {
    $executeRaw: async () => 1,
    monitor: { count: async () => 1 },
    maintenanceWindow: {
      create: async (input) => {
        writes.maintenance = input;
        return { ...windowRow(), monitors: [{ monitor: { id: monitorId } }] };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        writes.audit = data;
        return { id: "audit-id" };
      },
    },
  };
  const service = new MaintenanceService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const result = await service.create(
    workspaceId,
    "77777777-7777-4777-8777-777777777777",
    {
      title: "Database maintenance",
      description: " Planned\u0000 upgrade ",
      startsAt: "2026-12-01T01:00:00.000Z",
      endsAt: "2026-12-01T02:00:00.000Z",
      monitorIds: [monitorId],
    },
    "request-id",
  );
  assert.deepEqual(writes.maintenance.data.monitors.create, [
    { workspaceId, monitorId },
  ]);
  assert.equal(writes.maintenance.data.description, "Planned upgrade");
  assert.equal(writes.audit.action, "maintenance.created");
  assert.deepEqual(result.monitors, [{ id: monitorId }]);
});

test("creation rejects invalid intervals and cross-workspace monitors", async () => {
  let transactions = 0;
  const service = new MaintenanceService({
    db: {
      $transaction: async (work) => {
        transactions += 1;
        return work({
          $executeRaw: async () => 1,
          monitor: { count: async () => 0 },
        });
      },
    },
  });
  const base = {
    title: "Maintenance",
    description: "Description",
    startsAt: "2026-12-01T02:00:00.000Z",
    endsAt: "2026-12-01T01:00:00.000Z",
    monitorIds: [monitorId],
  };
  await assert.rejects(
    service.create(workspaceId, "actor", base, "request"),
    (error) => error.getResponse().code === "INVALID_MAINTENANCE_INTERVAL",
  );
  assert.equal(transactions, 0);
  await assert.rejects(
    service.create(
      workspaceId,
      "actor",
      { ...base, endsAt: "2026-12-01T03:00:00.000Z" },
      "request",
    ),
    (error) => error.getResponse().code === "INVALID_MAINTENANCE_MONITORS",
  );
});

test("listing is workspace scoped and cursor paginated", async () => {
  let query;
  const first = { ...windowRow(), monitors: [] };
  const second = {
    ...windowRow("55555555-5555-4555-8555-555555555555"),
    monitors: [],
  };
  const service = new MaintenanceService({
    db: {
      maintenanceWindow: {
        findMany: async (input) => {
          query = input;
          return [first, second];
        },
      },
    },
  });
  const result = await service.list(workspaceId, { limit: 1 });
  assert.deepEqual(query.where, { workspaceId });
  assert.equal(query.take, 2);
  assert.equal(result.items.length, 1);
  assert.equal(result.nextCursor, first.id);
});
