import assert from "node:assert/strict";
import test from "node:test";
import { applyPreIncidentResult } from "../dist/incident-opening.js";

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
    await applyPreIncidentResult(transaction, run, {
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

test("a locked state with an active incident cannot open another", async () => {
  let incidents = 0;
  const transaction = {
    $queryRaw: async () => [
      {
        health: "DOWN",
        lastObservedHealth: "DOWN",
        failureStreak: 3,
        recoveryStreak: 0,
        activeIncidentId: "44444444-4444-4444-8444-444444444444",
        failureThreshold: 3,
      },
    ],
    incident: { create: async () => void (incidents += 1) },
  };
  assert.equal(
    await applyPreIncidentResult(transaction, run, {
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
      completedAt,
    }),
    false,
  );
  assert.equal(incidents, 0);
});
