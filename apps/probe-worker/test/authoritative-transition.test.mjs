import assert from "node:assert/strict";
import test from "node:test";
import { persistQueuedProbeResult } from "../dist/result-persistence.js";

const runId = "11111111-1111-4111-8111-111111111111";
const monitorId = "33333333-3333-4333-8333-333333333333";
const completedAt = new Date("2026-01-01T00:03:01.000Z");

test("authoritative result commit applies the threshold transition once", async () => {
  let resultExists = false;
  const effects = { incidents: 0, events: 0, outbox: 0, states: 0 };
  const transaction = {
    $queryRaw: async (strings) => {
      const sql = strings.join("");
      if (sql.includes("FROM monitor_state")) {
        return [
          {
            health: "SUSPECTED_FAILURE",
            lastObservedHealth: "SUSPECTED_FAILURE",
            failureStreak: 2,
            recoveryStreak: 0,
            activeIncidentId: null,
            failureThreshold: 3,
            recoveryThreshold: 2,
          },
        ];
      }
      if (sql.includes("FROM maintenance_windows")) return [];
      return [{ id: runId }];
    },
    checkRun: {
      findUniqueOrThrow: async () => ({
        workspaceId: "22222222-2222-4222-8222-222222222222",
        monitorId,
        generation: 4,
        scheduledAt: new Date("2026-01-01T00:03:00.000Z"),
      }),
      updateMany: async () => ({ count: 1 }),
    },
    checkResult: {
      createMany: async () => {
        if (resultExists) return { count: 0 };
        resultExists = true;
        return { count: 1 };
      },
      findMany: async () => [
        { completedAt },
        { completedAt: new Date("2026-01-01T00:02:01.000Z") },
        { completedAt: new Date("2026-01-01T00:01:01.000Z") },
      ],
    },
    incident: {
      create: async () => {
        effects.incidents += 1;
        return { id: "44444444-4444-4444-8444-444444444444" };
      },
    },
    incidentEvent: {
      findFirst: async () => null,
      create: async ({ data }) => {
        effects.events += 1;
        return {
          id: "55555555-5555-4555-8555-555555555555",
          sequence: data.sequence,
        };
      },
    },
    alertDestination: { findMany: async () => [] },
    outboxEvent: {
      create: async () => void (effects.outbox += 1),
    },
    monitorState: {
      update: async () => void (effects.states += 1),
      updateMany: async () => ({ count: 0 }),
    },
  };
  const database = { $transaction: async (work) => work(transaction) };
  const result = {
    kind: "RESULT",
    lease: { runId, fencingToken: 8n },
    observation: {
      outcome: "FAILURE",
      failureCategory: "ENDPOINT",
      safeErrorCode: "TARGET_TIMEOUT",
      statusCode: null,
      durationMs: null,
      region: "local",
      startedAt: new Date("2026-01-01T00:03:00.000Z"),
      completedAt,
    },
  };

  assert.equal(await persistQueuedProbeResult(database, result), true);
  assert.equal(await persistQueuedProbeResult(database, result), false);
  assert.deepEqual(effects, {
    incidents: 1,
    events: 1,
    outbox: 1,
    states: 1,
  });
});
