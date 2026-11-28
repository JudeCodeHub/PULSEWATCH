import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../prisma/migrations/20261128010000_add_notification_schema/migration.sql",
  import.meta.url,
);

test("notification storage enforces tenant scope and delivery uniqueness", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /alert_subscriptions_scope_check/u);
  assert.match(sql, /alert_subscriptions_event_selection_check/u);
  assert.match(sql, /alert_subscriptions_all_monitors_key/u);
  assert.match(sql, /notification_deliveries_event_destination_key/u);
  assert.match(
    sql,
    /FOREIGN KEY \("workspace_id", "destination_id"\)[\s\S]*REFERENCES "alert_destinations"\("workspace_id", "id"\)/u,
  );
  assert.match(
    sql,
    /FOREIGN KEY \("workspace_id", "monitor_id"\)[\s\S]*REFERENCES "monitors"\("workspace_id", "id"\)/u,
  );
  assert.match(sql, /delivery_attempts_delivery_attempted_idx/u);
});
