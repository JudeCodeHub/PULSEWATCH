import assert from "node:assert/strict";
import test from "node:test";
import { applyEndpointResult } from "../dist/incident-opening.js";

const run = {
  workspaceId: "22222222-2222-4222-8222-222222222222",
  monitorId: "33333333-3333-4333-8333-333333333333",
  generation: 4,
  scheduledAt: new Date("2026-01-01T00:03:00.000Z"),
};
const completedAt = new Date("2026-01-01T00:03:01.000Z");

const stateQueries =
  (state, maintenance = [], boundaries = []) =>
  async (strings) => {
    const sql = strings.join("");
    if (sql.includes('AS "boundaryAt"')) return boundaries;
    return sql.includes("maintenance_windows") ? maintenance : [state];
  };

test("the threshold failure opens one incident under the state lock", async () => {
  const writes = {
    incident: null,
    state: null,
    events: [],
    outbox: null,
    destinationQuery: null,
  };
  const transaction = {
    $queryRaw: stateQueries({
      health: "SUSPECTED_FAILURE",
      lastObservedHealth: "SUSPECTED_FAILURE",
      failureStreak: 2,
      recoveryStreak: 0,
      activeIncidentId: null,
      failureThreshold: 3,
      recoveryThreshold: 2,
    }),
    checkResult: {
      findMany: async () => [
        { completedAt },
        { completedAt: new Date("2026-01-01T00:02:01.000Z") },
        { completedAt: new Date("2026-01-01T00:01:01.000Z") },
      ],
    },
    incident: {
      create: async (input) => {
        writes.incident = input;
        return { id: "44444444-4444-4444-8444-444444444444" };
      },
    },
    incidentEvent: {
      findFirst: async () => null,
      create: async (input) => {
        writes.events.push(input);
        return {
          id: "55555555-5555-4555-8555-555555555555",
          sequence: input.data.sequence,
        };
      },
    },
    alertDestination: {
      findMany: async (input) => {
        writes.destinationQuery = input;
        return [{ id: "destination-at-transition", type: "EMAIL", version: 3 }];
      },
    },
    outboxEvent: {
      create: async (input) => void (writes.outbox = input),
    },
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
  };

  assert.equal(
    await applyEndpointResult(transaction, run, {
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
      completedAt,
    }),
    true,
  );
  assert.equal(
    writes.incident.data.observedStartAt.toISOString(),
    "2026-01-01T00:01:01.000Z",
  );
  assert.equal(writes.incident.data.detectedAt, completedAt);
  assert.equal(writes.state.data.health, "DOWN");
  assert.equal(writes.state.data.failureStreak, 3);
  assert.equal(
    writes.state.data.activeIncidentId,
    "44444444-4444-4444-8444-444444444444",
  );
  assert.equal(writes.events[0].data.type, "OPENED");
  assert.equal(writes.events[0].data.sequence, 1);
  assert.equal(writes.outbox.data.kind, "incident.notification.opened");
  assert.equal(writes.outbox.data.payload.transitionSequence, 1);
  assert.equal(
    writes.outbox.data.payload.notificationEligibility,
    "ELIGIBLE_AT_TRANSITION",
  );
  assert.equal(
    writes.outbox.data.payload.transitionScheduledAt,
    run.scheduledAt.toISOString(),
  );
  assert.deepEqual(writes.outbox.data.payload.destinationSnapshot, [
    {
      destinationId: "destination-at-transition",
      destinationType: "EMAIL",
      destinationVersion: 3,
    },
  ]);
  assert.equal(
    writes.destinationQuery.where.subscriptions.some.incidentOpened,
    true,
  );
  assert.deepEqual(writes.destinationQuery.where.OR, [
    { type: "WEBHOOK" },
    { type: "EMAIL", verifiedAt: { not: null } },
  ]);
});

test("the confirming success resolves the active incident", async () => {
  const writes = { incident: null, state: null, event: null, outbox: null };
  const transaction = {
    $queryRaw: stateQueries({
      health: "RECOVERING",
      lastObservedHealth: "RECOVERING",
      failureStreak: 0,
      recoveryStreak: 1,
      activeIncidentId: "44444444-4444-4444-8444-444444444444",
      failureThreshold: 3,
      recoveryThreshold: 2,
    }),
    incident: {
      update: async (input) => void (writes.incident = input),
    },
    incidentEvent: {
      findFirst: async () => ({ sequence: 2 }),
      create: async (input) => {
        writes.event = input;
        return {
          id: "66666666-6666-4666-8666-666666666666",
          sequence: input.data.sequence,
        };
      },
    },
    alertDestination: { findMany: async () => [] },
    outboxEvent: {
      create: async (input) => void (writes.outbox = input),
    },
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
  };
  assert.equal(
    await applyEndpointResult(transaction, run, {
      outcome: "SUCCESS",
      failureCategory: null,
      completedAt,
    }),
    true,
  );
  assert.equal(writes.incident.data.resolvedAt, completedAt);
  assert.equal(writes.state.data.health, "HEALTHY");
  assert.equal(writes.state.data.activeIncidentId, null);
  assert.equal(writes.event.data.type, "RESOLVED");
  assert.equal(writes.event.data.sequence, 3);
  assert.equal(writes.outbox.data.kind, "incident.notification.resolved");
  assert.equal(writes.outbox.data.payload.transitionSequence, 3);
  assert.equal(
    writes.outbox.data.payload.notificationEligibility,
    "ELIGIBLE_AT_TRANSITION",
  );
});

test("the first recovery success appends one ordered timeline event", async () => {
  const writes = { events: [], outbox: 0 };
  const transaction = {
    $queryRaw: stateQueries({
      health: "DOWN",
      lastObservedHealth: "DOWN",
      failureStreak: 3,
      recoveryStreak: 0,
      activeIncidentId: "44444444-4444-4444-8444-444444444444",
      failureThreshold: 3,
      recoveryThreshold: 2,
    }),
    incident: { update: async () => ({}) },
    incidentEvent: {
      findFirst: async () => ({ sequence: 1 }),
      create: async (input) => {
        writes.events.push(input);
        return { id: "event-id", sequence: input.data.sequence };
      },
    },
    outboxEvent: { create: async () => void (writes.outbox += 1) },
    monitorState: { update: async () => ({}) },
  };
  await applyEndpointResult(transaction, run, {
    outcome: "SUCCESS",
    failureCategory: null,
    completedAt,
  });
  assert.equal(writes.events.length, 1);
  assert.equal(writes.events[0].data.type, "RECOVERY_STARTED");
  assert.equal(writes.events[0].data.sequence, 2);
  assert.equal(writes.outbox, 0);
});

test("system observations reset streaks without resolving an active incident", async () => {
  const writes = { incident: null, state: null };
  const transaction = {
    $queryRaw: stateQueries({
      health: "RECOVERING",
      lastObservedHealth: "DOWN",
      failureStreak: 0,
      recoveryStreak: 1,
      activeIncidentId: "44444444-4444-4444-8444-444444444444",
      failureThreshold: 3,
      recoveryThreshold: 2,
    }),
    incident: {
      update: async (input) => void (writes.incident = input),
    },
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
  };
  assert.equal(
    await applyEndpointResult(transaction, run, {
      outcome: "SYSTEM_ERROR",
      failureCategory: "WORKER",
      completedAt,
    }),
    true,
  );
  assert.deepEqual(writes.incident.data, { recoveryStartedAt: null });
  assert.equal(writes.state.data.health, "UNKNOWN");
  assert.equal(writes.state.data.failureStreak, 0);
  assert.equal(writes.state.data.recoveryStreak, 0);
  assert.equal("activeIncidentId" in writes.state.data, false);
  assert.equal("lastObservedHealth" in writes.state.data, false);
});

test("stale unknown observations cannot overwrite current health", async () => {
  let updates = 0;
  const transaction = {
    $queryRaw: async () => [],
    monitorState: { update: async () => void (updates += 1) },
  };
  assert.equal(
    await applyEndpointResult(transaction, run, {
      outcome: "UNKNOWN",
      failureCategory: null,
      completedAt,
    }),
    false,
  );
  assert.equal(updates, 0);
});

test("maintenance-covered observations update freshness without transitions", async () => {
  const writes = { state: null, incidents: 0, events: 0, outbox: 0 };
  const transaction = {
    $queryRaw: stateQueries(
      {
        health: "SUSPECTED_FAILURE",
        lastObservedHealth: "SUSPECTED_FAILURE",
        failureStreak: 2,
        recoveryStreak: 0,
        activeIncidentId: null,
        failureThreshold: 3,
        recoveryThreshold: 2,
      },
      [{ id: "maintenance-id" }],
    ),
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
    incident: { create: async () => void (writes.incidents += 1) },
    incidentEvent: { create: async () => void (writes.events += 1) },
    outboxEvent: { create: async () => void (writes.outbox += 1) },
  };
  assert.equal(
    await applyEndpointResult(transaction, run, {
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
      completedAt,
    }),
    true,
  );
  assert.deepEqual(writes.state.data, {
    lastScheduledAt: run.scheduledAt,
    lastResultAt: completedAt,
    failureStreak: 0,
    recoveryStreak: 0,
    version: { increment: 1 },
  });
  assert.deepEqual(
    {
      incidents: writes.incidents,
      events: writes.events,
      outbox: writes.outbox,
    },
    { incidents: 0, events: 0, outbox: 0 },
  );
});

test("the first post-maintenance failure starts a fresh streak", async () => {
  const writes = { state: null, incidents: 0 };
  const transaction = {
    $queryRaw: stateQueries(
      {
        health: "SUSPECTED_FAILURE",
        lastObservedHealth: "SUSPECTED_FAILURE",
        lastScheduledAt: new Date("2026-01-01T00:01:00.000Z"),
        failureStreak: 2,
        recoveryStreak: 0,
        activeIncidentId: null,
        failureThreshold: 3,
        recoveryThreshold: 2,
      },
      [],
      [{ boundaryAt: new Date("2026-01-01T00:02:00.000Z") }],
    ),
    monitorState: {
      update: async (input) => void (writes.state = input),
    },
    incident: { create: async () => void (writes.incidents += 1) },
  };
  await applyEndpointResult(transaction, run, {
    outcome: "FAILURE",
    failureCategory: "ENDPOINT",
    completedAt,
  });
  assert.equal(writes.state.data.failureStreak, 1);
  assert.equal(writes.state.data.health, "SUSPECTED_FAILURE");
  assert.equal(writes.incidents, 0);
});
