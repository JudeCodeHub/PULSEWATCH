import assert from "node:assert/strict";
import test from "node:test";
import { MaintenanceService } from "../dist/maintenance/maintenance.service.js";
import { parseMaintenanceVersion } from "../dist/maintenance/maintenance.controller.js";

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
  const result = await service.list(workspaceId, {
    limit: 1,
    monitorId,
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-02T00:00:00.000Z",
  });
  assert.deepEqual(query.where, {
    workspaceId,
    monitors: { some: { monitorId, workspaceId } },
    endsAt: { gt: new Date("2026-12-01T00:00:00.000Z") },
    startsAt: { lt: new Date("2026-12-02T00:00:00.000Z") },
  });
  assert.equal(query.take, 2);
  assert.equal(result.items.length, 1);
  assert.equal(result.nextCursor, first.id);
});

test("editing uses optimistic versioning and atomically replaces monitors", async () => {
  const writes = { update: null, deleted: 0, associations: null, audit: null };
  const transaction = {
    $executeRaw: async () => 1,
    maintenanceWindow: {
      findFirst: async () => ({
        startsAt: new Date("2026-12-01T01:00:00.000Z"),
        endsAt: new Date("2026-12-01T02:00:00.000Z"),
        cancelledAt: null,
      }),
      updateMany: async (input) => {
        writes.update = input;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...windowRow(), monitors: [] }),
    },
    monitor: { count: async () => 1 },
    maintenanceMonitor: {
      deleteMany: async () => void (writes.deleted += 1),
      createMany: async ({ data }) => void (writes.associations = data),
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
  await service.update(
    workspaceId,
    windowRow().id,
    "actor",
    1,
    { title: "Updated", monitorIds: [monitorId] },
    "request",
  );
  assert.equal(writes.update.where.version, 1);
  assert.deepEqual(writes.update.data.version, { increment: 1 });
  assert.equal(writes.deleted, 1);
  assert.deepEqual(writes.associations, [
    { maintenanceId: windowRow().id, workspaceId, monitorId },
  ]);
  assert.equal(writes.audit.action, "maintenance.updated");
});

test("cancellation is version checked, irreversible, and audited", async () => {
  const writes = { update: null, audit: null };
  const transaction = {
    maintenanceWindow: {
      updateMany: async (input) => {
        writes.update = input;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...windowRow(), monitors: [] }),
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
  const cancelledAt = new Date("2026-11-28T01:00:00.000Z");
  await service.cancel(
    workspaceId,
    windowRow().id,
    "actor",
    2,
    "request",
    cancelledAt,
  );
  assert.deepEqual(writes.update.where, {
    id: windowRow().id,
    workspaceId,
    version: 2,
    cancelledAt: null,
  });
  assert.equal(writes.update.data.cancelledAt, cancelledAt);
  assert.equal(writes.audit.action, "maintenance.cancelled");
});

test("maintenance If-Match requires a quoted positive version", () => {
  assert.equal(parseMaintenanceVersion('"4"'), 4);
  for (const value of [undefined, "4", 'W/"4"', '"0"']) {
    assert.throws(() => parseMaintenanceVersion(value), /If-Match/u);
  }
});
