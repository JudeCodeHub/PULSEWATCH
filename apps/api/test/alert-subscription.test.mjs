import assert from "node:assert/strict";
import test from "node:test";
import { AlertSubscriptionService } from "../dist/alerts/alert-subscription.service.js";

const workspaceId = "22222222-2222-4222-8222-222222222222";
const destinationId = "33333333-3333-4333-8333-333333333333";
const monitorId = "44444444-4444-4444-8444-444444444444";

function databaseFor(reportedSubscriptions, monitorCount = 1) {
  let created;
  const transaction = {
    $executeRaw: async () => undefined,
    alertDestination: {
      findFirst: async () => ({ id: destinationId }),
    },
    monitor: { count: async () => monitorCount },
    alertSubscription: {
      deleteMany: async () => ({ count: 1 }),
      createMany: async ({ data }) => {
        created = data;
        return { count: data.length };
      },
      findMany: async () => reportedSubscriptions,
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  return {
    database: { db: { $transaction: async (work) => work(transaction) } },
    created: () => created,
  };
}

test("all-monitor subscriptions explicitly include future monitors", async () => {
  const fixture = databaseFor([
    {
      monitorId: null,
      allMonitors: true,
      incidentOpened: true,
      incidentResolved: false,
    },
  ]);
  const service = new AlertSubscriptionService(fixture.database);
  const result = await service.replace(
    workspaceId,
    destinationId,
    "actor-id",
    {
      allMonitors: true,
      monitorIds: [],
      incidentOpened: true,
      incidentResolved: false,
    },
    "request-id",
  );
  assert.equal(fixture.created()[0].monitorId, null);
  assert.equal(result.includesFutureMonitors, true);
  assert.deepEqual(result.monitorIds, []);
});

test("individual monitor subscriptions are fixed and tenant validated", async () => {
  const fixture = databaseFor([
    {
      monitorId,
      allMonitors: false,
      incidentOpened: true,
      incidentResolved: true,
    },
  ]);
  const service = new AlertSubscriptionService(fixture.database);
  const result = await service.replace(
    workspaceId,
    destinationId,
    "actor-id",
    {
      allMonitors: false,
      monitorIds: [monitorId, monitorId],
      incidentOpened: true,
      incidentResolved: true,
    },
    "request-id",
  );
  assert.equal(fixture.created().length, 1);
  assert.equal(result.includesFutureMonitors, false);
  assert.deepEqual(result.monitorIds, [monitorId]);
});

test("invalid event selections and cross-workspace monitor IDs are rejected", async () => {
  const service = new AlertSubscriptionService(databaseFor([], 0).database);
  await assert.rejects(
    service.replace(
      workspaceId,
      destinationId,
      "actor-id",
      {
        allMonitors: false,
        monitorIds: [monitorId],
        incidentOpened: true,
        incidentResolved: false,
      },
      "request-id",
    ),
    (error) => error.getStatus() === 400,
  );
  await assert.rejects(
    service.replace(
      workspaceId,
      destinationId,
      "actor-id",
      {
        allMonitors: true,
        monitorIds: [],
        incidentOpened: false,
        incidentResolved: false,
      },
      "request-id",
    ),
    (error) => error.getStatus() === 400,
  );
});
