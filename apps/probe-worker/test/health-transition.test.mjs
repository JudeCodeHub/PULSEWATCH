import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceActiveIncidentHealth,
  advancePreIncidentHealth,
  MONITOR_HEALTH_VALUES,
  transitionHealth,
} from "../dist/health-transition.js";

function pendingState() {
  return {
    health: "PENDING",
    lastObservedHealth: null,
    failureStreak: 0,
    recoveryStreak: 0,
  };
}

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

test("two failures followed by success reset before threshold", () => {
  let state = advancePreIncidentHealth(pendingState(), "FAILURE", 3);
  assert.equal(state.failureStreak, 1);
  assert.equal(state.health, "SUSPECTED_FAILURE");
  assert.equal(state.shouldOpenIncident, false);

  state = advancePreIncidentHealth(state, "FAILURE", 3);
  assert.equal(state.failureStreak, 2);
  assert.equal(state.shouldOpenIncident, false);

  state = advancePreIncidentHealth(state, "SUCCESS", 3);
  assert.equal(state.failureStreak, 0);
  assert.equal(state.recoveryStreak, 0);
  assert.equal(state.health, "HEALTHY");
  assert.equal(state.shouldOpenIncident, false);
});

test("the threshold-reaching failure emits one incident-opening decision", () => {
  let state = pendingState();
  state = advancePreIncidentHealth(state, "FAILURE", 3);
  state = advancePreIncidentHealth(state, "FAILURE", 3);
  state = advancePreIncidentHealth(state, "FAILURE", 3);
  assert.equal(state.failureStreak, 3);
  assert.equal(state.shouldOpenIncident, true);
});

test("pre-incident streak inputs reject invalid counters and thresholds", () => {
  assert.throws(
    () => advancePreIncidentHealth(pendingState(), "FAILURE", 0),
    RangeError,
  );
  assert.throws(
    () =>
      advancePreIncidentHealth(
        { ...pendingState(), failureStreak: -1 },
        "FAILURE",
        3,
      ),
    RangeError,
  );
});

test("an interrupted recovery does not resolve the active incident", () => {
  const down = {
    health: "DOWN",
    lastObservedHealth: "DOWN",
    failureStreak: 3,
    recoveryStreak: 0,
  };
  let state = advanceActiveIncidentHealth(down, "SUCCESS", 2);
  assert.equal(state.health, "RECOVERING");
  assert.equal(state.recoveryStreak, 1);
  assert.equal(state.shouldResolveIncident, false);

  state = advanceActiveIncidentHealth(state, "FAILURE", 2);
  assert.equal(state.health, "DOWN");
  assert.equal(state.recoveryStreak, 0);
  assert.equal(state.shouldResolveIncident, false);
});

test("two consecutive successes confirm active incident recovery", () => {
  const down = {
    health: "DOWN",
    lastObservedHealth: "DOWN",
    failureStreak: 3,
    recoveryStreak: 0,
  };
  let state = advanceActiveIncidentHealth(down, "SUCCESS", 2);
  state = advanceActiveIncidentHealth(state, "SUCCESS", 2);
  assert.equal(state.health, "HEALTHY");
  assert.equal(state.recoveryStreak, 0);
  assert.equal(state.shouldResolveIncident, true);
});

test("generated flapping sequences open only after consecutive failures", () => {
  for (let bits = 0; bits < 64; bits += 1) {
    let state = pendingState();
    let consecutiveFailures = 0;
    for (let index = 0; index < 6; index += 1) {
      const observation = bits & (1 << index) ? "FAILURE" : "SUCCESS";
      consecutiveFailures =
        observation === "FAILURE" ? consecutiveFailures + 1 : 0;
      state = advancePreIncidentHealth(state, observation, 3);
      assert.equal(
        state.shouldOpenIncident,
        consecutiveFailures >= 3,
        `sequence ${bits.toString(2).padStart(6, "0")} at ${index}`,
      );
      if (state.shouldOpenIncident) break;
    }
  }
});
