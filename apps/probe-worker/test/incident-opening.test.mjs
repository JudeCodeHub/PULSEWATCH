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

test("the threshold failure opens one incident under the state lock", async () => {
  const writes = { incident: null, state: null };
  const transaction = {
    $queryRaw: async () => [
      {
        health: "SUSPECTED_FAILURE",
        lastObservedHealth: "SUSPECTED_FAILURE",
        failureStreak: 2,
        recoveryStreak: 0,
        activeIncidentId: null,
        failureThreshold: 3,
        recoveryThreshold: 2,
      },
    ],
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
});

test("the confirming success resolves the active incident", async () => {
  const writes = { incident: null, state: null };
  const transaction = {
    $queryRaw: async () => [
      {
        health: "RECOVERING",
        lastObservedHealth: "RECOVERING",
        failureStreak: 0,
        recoveryStreak: 1,
        activeIncidentId: "44444444-4444-4444-8444-444444444444",
        failureThreshold: 3,
        recoveryThreshold: 2,
      },
    ],
    incident: {
      update: async (input) => void (writes.incident = input),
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
});

test("system observations reset streaks without resolving an active incident", async () => {
  const writes = { incident: null, state: null };
  const transaction = {
    $queryRaw: async () => [
      {
        health: "RECOVERING",
        lastObservedHealth: "DOWN",
        failureStreak: 0,
        recoveryStreak: 1,
        activeIncidentId: "44444444-4444-4444-8444-444444444444",
        failureThreshold: 3,
        recoveryThreshold: 2,
      },
    ],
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
