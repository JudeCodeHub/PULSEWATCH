import assert from "node:assert/strict";
import test from "node:test";
import { generateHourlyRollup } from "../dist/metrics/hourly-rollup.js";

function memoryStore() {
  const rows = new Map();
  return {
    rows,
    async upsert({ where, create, update }) {
      const key = `${where.monitorId_bucketStart.monitorId}:${where.monitorId_bucketStart.bucketStart.toISOString()}`;
      const current = rows.get(key);
      const row = current ? { ...current, ...update } : { ...create };
      rows.set(key, row);
      return row;
    },
  };
}

const base = {
  workspaceId: "workspace-1",
  monitorId: "monitor-1",
  bucketStart: new Date("2026-01-01T00:00:00.000Z"),
  healthyMs: 3_480_000,
  failedMs: 60_000,
  unknownMs: 60_000,
  excludedMs: 0,
  latencySumMs: 5_000n,
  latencyCount: 58,
  maxLatencyMs: 250,
  failureCount: 1,
  calculatedAt: new Date("2026-01-01T01:01:00.000Z"),
};

test("retrying an hourly rollup replaces the same unique bucket", async () => {
  const store = memoryStore();
  await generateHourlyRollup(store, base);
  await generateHourlyRollup(store, base);

  assert.equal(store.rows.size, 1);
  assert.deepEqual([...store.rows.values()][0], base);
});

test("recalculation replaces totals when a delayed valid result arrives", async () => {
  const store = memoryStore();
  await generateHourlyRollup(store, base);
  await generateHourlyRollup(store, {
    ...base,
    healthyMs: 3_540_000,
    unknownMs: 0,
    latencySumMs: 5_120n,
    latencyCount: 59,
    maxLatencyMs: 250,
    calculatedAt: new Date("2026-01-01T01:05:00.000Z"),
  });

  const result = [...store.rows.values()][0];
  assert.equal(store.rows.size, 1);
  assert.equal(result.healthyMs, 3_540_000);
  assert.equal(result.unknownMs, 0);
  assert.equal(result.latencyCount, 59);
  assert.equal(result.latencySumMs, 5_120n);
});
