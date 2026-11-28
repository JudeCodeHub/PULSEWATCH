import assert from "node:assert/strict";
import test from "node:test";
import { IncidentService } from "../dist/incidents/incident.service.js";

const workspaceId = "22222222-2222-4222-8222-222222222222";
const incidentId = "44444444-4444-4444-8444-444444444444";
const observedStartAt = new Date("2026-01-01T00:00:00.000Z");

test("incident listing is workspace scoped and cursor paginated", async () => {
  let query;
  const service = new IncidentService({
    db: {
      incident: {
        findMany: async (input) => {
          query = input;
          return [
            {
              id: incidentId,
              monitorId: "33333333-3333-4333-8333-333333333333",
              detectedAt: observedStartAt,
              monitor: { name: "Public API" },
            },
            {
              id: "55555555-5555-4555-8555-555555555555",
              monitorId: "33333333-3333-4333-8333-333333333333",
              detectedAt: observedStartAt,
              monitor: { name: "Public API" },
            },
          ];
        },
      },
    },
  });
  const result = await service.list(workspaceId, {
    status: "active",
    limit: 1,
  });
  assert.deepEqual(query.where, { workspaceId, resolvedAt: null });
  assert.equal(query.take, 2);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].monitorName, "Public API");
  assert.equal(result.nextCursor, incidentId);
  assert.equal("url" in result.items[0], false);
});

test("incident detail returns ordered events and sanitized related checks", async () => {
  let incidentQuery;
  let checkQuery;
  const service = new IncidentService({
    db: {
      incident: {
        findFirst: async (input) => {
          incidentQuery = input;
          return {
            id: incidentId,
            workspaceId,
            monitorId: "33333333-3333-4333-8333-333333333333",
            observedStartAt,
            resolvedAt: null,
            monitor: { name: "Public API" },
            events: [{ id: "event", type: "OPENED", sequence: 1, text: null }],
          };
        },
      },
      checkResult: {
        findMany: async (input) => {
          checkQuery = input;
          return [
            {
              id: "66666666-6666-4666-8666-666666666666",
              outcome: "FAILURE",
              safeErrorCode: "TARGET_TIMEOUT",
            },
          ];
        },
      },
    },
  });
  const result = await service.detail(workspaceId, incidentId, {
    checksLimit: 50,
  });
  assert.deepEqual(incidentQuery.where, { id: incidentId, workspaceId });
  assert.deepEqual(incidentQuery.select.events.orderBy, { sequence: "asc" });
  assert.equal(checkQuery.where.workspaceId, workspaceId);
  assert.equal(checkQuery.where.monitorId, result.monitorId);
  assert.equal(checkQuery.where.completedAt.gte, observedStartAt);
  assert.deepEqual(Object.keys(checkQuery.select).sort(), [
    "completedAt",
    "durationMs",
    "failureCategory",
    "id",
    "outcome",
    "region",
    "runId",
    "safeErrorCode",
    "scheduledAt",
    "startedAt",
    "statusCode",
  ]);
  assert.equal(result.monitorName, "Public API");
  assert.equal(result.checks.items[0].safeErrorCode, "TARGET_TIMEOUT");
  assert.doesNotMatch(JSON.stringify(result), /url|header|responseBody/iu);
});
