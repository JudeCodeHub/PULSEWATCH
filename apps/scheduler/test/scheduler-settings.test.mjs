import assert from "node:assert/strict";
import test from "node:test";
import { readSchedulerSettings } from "../dist/scheduler-settings.js";

test("scheduler fairness and concurrency controls are configurable", () => {
  assert.deepEqual(
    readSchedulerSettings({
      SCHEDULER_BATCH_SIZE: "40",
      SCHEDULER_MAX_PER_WORKSPACE: "4",
      SCHEDULER_CONCURRENCY: "3",
    }),
    { batchSize: 40, maxPerWorkspace: 4, concurrency: 3 },
  );
});

test("invalid or unfair scheduler controls fail validation", () => {
  assert.throws(
    () =>
      readSchedulerSettings({
        SCHEDULER_BATCH_SIZE: "5",
        SCHEDULER_MAX_PER_WORKSPACE: "6",
        SCHEDULER_CONCURRENCY: "0",
      }),
    /SCHEDULER_MAX_PER_WORKSPACE|SCHEDULER_CONCURRENCY/u,
  );
});
