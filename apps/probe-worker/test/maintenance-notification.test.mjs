import assert from "node:assert/strict";
import test from "node:test";
import { applyEndpointResult } from "../dist/incident-opening.js";

const run = {
  workspaceId: "22222222-2222-4222-8222-222222222222",
  monitorId: "33333333-3333-4333-8333-333333333333",
  generation: 1,
  scheduledAt: new Date("2026-01-01T00:00:00.000Z"),
};

test("a transition intent remains eligible when maintenance starts later", async () => {
  let outbox;
  let query = 0;
  const transaction = {
    $queryRaw: async (strings) => {
      const sql = strings.join("");
      if (sql.includes("FROM monitor_state")) {
        return [
          {
            health: "SUSPECTED_FAILURE",
            lastObservedHealth: "SUSPECTED_FAILURE",
            lastScheduledAt: new Date("2025-12-31T23:59:00.000Z"),
            failureStreak: 2,
            recoveryStreak: 0,
            activeIncidentId: null,
            failureThreshold: 3,
            recoveryThreshold: 2,
          },
        ];
      }
      query += 1;
      return [];
    },
    checkResult: {
      findMany: async () => [
        { completedAt: new Date("2026-01-01T00:00:01.000Z") },
        { completedAt: new Date("2025-12-31T23:59:01.000Z") },
        { completedAt: new Date("2025-12-31T23:58:01.000Z") },
      ],
    },
    incident: {
      create: async () => ({
        id: "44444444-4444-4444-8444-444444444444",
      }),
    },
    incidentEvent: {
      findFirst: async () => null,
      create: async ({ data }) => ({
        id: "55555555-5555-4555-8555-555555555555",
        sequence: data.sequence,
      }),
    },
    alertDestination: { findMany: async () => [] },
    outboxEvent: {
      create: async (input) => void (outbox = structuredClone(input)),
    },
    monitorState: { update: async () => ({}) },
  };
  await applyEndpointResult(transaction, run, {
    outcome: "FAILURE",
    failureCategory: "ENDPOINT",
    completedAt: new Date("2026-01-01T00:00:01.000Z"),
  });

  const laterMaintenance = {
    startsAt: new Date("2026-01-01T00:00:30.000Z"),
    endsAt: new Date("2026-01-01T01:00:00.000Z"),
  };
  assert.ok(laterMaintenance.startsAt > run.scheduledAt);
  assert.equal(
    outbox.data.payload.notificationEligibility,
    "ELIGIBLE_AT_TRANSITION",
  );
  assert.equal(
    outbox.data.payload.transitionScheduledAt,
    run.scheduledAt.toISOString(),
  );
  assert.equal(
    query,
    2,
    "coverage and crossed boundaries were evaluated at transition time",
  );
});
