import assert from "node:assert/strict";
import test from "node:test";
import {
  MONITOR_HEALTH_VALUES,
  transitionHealth,
} from "../dist/health-transition.js";

test("success and failure derive explicit incident-aware health", () => {
  assert.deepEqual(
    transitionHealth({
      current: "PENDING",
      lastObservedHealth: null,
      signal: "PROBE_SUCCESS",
      hasActiveIncident: false,
    }),
    { health: "HEALTHY", lastObservedHealth: "HEALTHY" },
  );
  assert.equal(
    transitionHealth({
      current: "HEALTHY",
      lastObservedHealth: "HEALTHY",
      signal: "PROBE_FAILURE",
      hasActiveIncident: false,
    }).health,
    "SUSPECTED_FAILURE",
  );
  assert.equal(
    transitionHealth({
      current: "DOWN",
      lastObservedHealth: "DOWN",
      signal: "PROBE_SUCCESS",
      hasActiveIncident: true,
    }).health,
    "RECOVERING",
  );
  assert.equal(
    transitionHealth({
      current: "RECOVERING",
      lastObservedHealth: "RECOVERING",
      signal: "PROBE_FAILURE",
      hasActiveIncident: true,
    }).health,
    "DOWN",
  );
});

test("unknown, pause, and reset preserve the last usable observation", () => {
  for (const [signal, health] of [
    ["MONITORING_UNKNOWN", "UNKNOWN"],
    ["PAUSE", "PAUSED"],
    ["RESET", "PENDING"],
  ]) {
    assert.deepEqual(
      transitionHealth({
        current: "HEALTHY",
        lastObservedHealth: "HEALTHY",
        signal,
        hasActiveIncident: false,
      }),
      { health, lastObservedHealth: "HEALTHY" },
    );
  }
});

test("every persisted health has a deterministic transition for every signal", () => {
  const signals = [
    "PROBE_SUCCESS",
    "PROBE_FAILURE",
    "MONITORING_UNKNOWN",
    "PAUSE",
    "RESET",
    "RECOVERY_CONFIRMED",
  ];
  for (const current of MONITOR_HEALTH_VALUES) {
    for (const signal of signals) {
      const first = transitionHealth({
        current,
        lastObservedHealth: "HEALTHY",
        signal,
        hasActiveIncident: current === "DOWN" || current === "RECOVERING",
      });
      const second = transitionHealth({
        current,
        lastObservedHealth: "HEALTHY",
        signal,
        hasActiveIncident: current === "DOWN" || current === "RECOVERING",
      });
      assert.deepEqual(first, second);
      assert.ok(MONITOR_HEALTH_VALUES.includes(first.health));
    }
  }
});
