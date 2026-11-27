import assert from "node:assert/strict";
import test from "node:test";
import {
  claimDueMonitors,
  pollDueMonitors,
  SCHEDULER_POLL_INTERVAL_MS,
} from "../dist/due-monitor-claimer.js";

test("due monitor claim is transactional, locked, and excludes inactive resources", async () => {
  let sql;
  let values;
  let transactions = 0;
  const rows = [{ id: "monitor-id", workspaceId: "workspace-id" }];
  const database = {
    $transaction: async (work) => {
      transactions += 1;
      return work({
        $queryRaw: async (strings, ...parameters) => {
          sql = strings.join("?");
          values = parameters;
          return rows;
        },
      });
    },
  };

  assert.equal(await claimDueMonitors(database, 25), rows);
  assert.equal(transactions, 1);
  assert.deepEqual(values, [10, 25]);
  assert.match(sql, /PARTITION BY candidate\.workspace_id/u);
  assert.match(sql, /ranked\.workspace_rank <=/u);
  assert.match(sql, /FOR UPDATE OF m SKIP LOCKED/u);
  assert.match(sql, /m\.enabled = TRUE/u);
  assert.match(sql, /m\.deleted_at IS NULL/u);
  assert.match(sql, /w\.deleting_at IS NULL/u);
  assert.match(sql, /m\.next_due_at <= CURRENT_TIMESTAMP/u);
});

test("scheduler polls due monitors every two seconds until shutdown", async () => {
  const controller = new AbortController();
  let claims = 0;
  const waits = [];
  await pollDueMonitors({
    signal: controller.signal,
    claim: async () => void (claims += 1),
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
      controller.abort();
    },
  });
  assert.equal(claims, 1);
  assert.deepEqual(waits, [SCHEDULER_POLL_INTERVAL_MS]);
});
