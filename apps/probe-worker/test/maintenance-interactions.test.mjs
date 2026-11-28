import assert from "node:assert/strict";
import test from "node:test";
import {
  maintenanceCoversInstant,
  unionMaintenanceIntervals,
} from "@pulsewatch/contracts";
import { applyEndpointResult } from "../dist/incident-opening.js";

const workspaceId = "22222222-2222-4222-8222-222222222222";
const monitorId = "33333333-3333-4333-8333-333333333333";
const incidentId = "44444444-4444-4444-8444-444444444444";
const completedAt = new Date("2026-01-01T01:00:01.000Z");

function run(scheduledAt = new Date("2026-01-01T01:00:00.000Z")) {
  return { workspaceId, monitorId, generation: 1, scheduledAt };
}

function activeIncidentState(overrides = {}) {
  return {
    health: "DOWN",
    lastObservedHealth: "DOWN",
    lastScheduledAt: new Date("2026-01-01T00:59:00.000Z"),
    failureStreak: 3,
    recoveryStreak: 0,
    activeIncidentId: incidentId,
    failureThreshold: 3,
    recoveryThreshold: 2,
    ...overrides,
  };
}

function queryPlan(state, maintenance, boundaries = []) {
  return async (strings) => {
    const sql = strings.join("");
    if (sql.includes("FROM monitor_state")) return [state];
    if (sql.includes('AS "boundaryAt"')) return boundaries;
    if (sql.includes("FROM maintenance_windows")) return maintenance;
    return [];
  };
}

test("maintenance retains an existing incident and suppresses recovery", async () => {
  const writes = { state: null, incident: 0, events: 0, outbox: 0 };
  const transaction = {
    $queryRaw: queryPlan(activeIncidentState(), [{ id: "maintenance" }]),
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
    incident: { update: async () => void (writes.incident += 1) },
    incidentEvent: { create: async () => void (writes.events += 1) },
    outboxEvent: { create: async () => void (writes.outbox += 1) },
  };
  await applyEndpointResult(transaction, run(), {
    outcome: "SUCCESS",
    failureCategory: null,
    completedAt,
  });
  assert.equal(writes.state.data.failureStreak, 0);
  assert.equal(writes.state.data.recoveryStreak, 0);
  assert.equal("health" in writes.state.data, false);
  assert.equal("activeIncidentId" in writes.state.data, false);
  assert.deepEqual(
    { incident: writes.incident, events: writes.events, outbox: writes.outbox },
    { incident: 0, events: 0, outbox: 0 },
  );
});

test("cancellation boundary requires a fresh recovery sequence", async () => {
  const writes = { incident: [], state: null, events: [] };
  const transaction = {
    $queryRaw: queryPlan(
      activeIncidentState({
        health: "RECOVERING",
        recoveryStreak: 1,
        lastScheduledAt: new Date("2026-01-01T00:30:00.000Z"),
      }),
      [],
      [{ boundaryAt: new Date("2026-01-01T00:45:00.000Z") }],
    ),
    incident: {
      update: async (input) => void writes.incident.push(input),
    },
    incidentEvent: {
      findFirst: async () => ({ sequence: 1 }),
      create: async (input) => void writes.events.push(input),
    },
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
  };
  await applyEndpointResult(transaction, run(), {
    outcome: "SUCCESS",
    failureCategory: null,
    completedAt,
  });
  assert.equal(writes.state.data.health, "RECOVERING");
  assert.equal(writes.state.data.recoveryStreak, 1);
  assert.equal("activeIncidentId" in writes.state.data, false);
  assert.equal(
    writes.incident.some(({ data }) => "resolvedAt" in data),
    false,
  );
  assert.equal(writes.events.at(-1).data.type, "RECOVERY_STARTED");
});

test("overlaps and exact boundaries produce one half-open suppression period", () => {
  const effective = unionMaintenanceIntervals([
    {
      windowId: "first",
      monitorId,
      startsAt: new Date("2026-01-01T00:00:00.000Z"),
      endsAt: new Date("2026-01-01T01:00:00.000Z"),
    },
    {
      windowId: "second",
      monitorId,
      startsAt: new Date("2026-01-01T00:30:00.000Z"),
      endsAt: new Date("2026-01-01T02:00:00.000Z"),
    },
  ]);
  assert.equal(effective.length, 1);
  assert.equal(
    maintenanceCoversInstant(
      effective,
      monitorId,
      new Date("2026-01-01T00:00:00.000Z"),
    ),
    true,
  );
  assert.equal(
    maintenanceCoversInstant(
      effective,
      monitorId,
      new Date("2026-01-01T02:00:00.000Z"),
    ),
    false,
  );
});
