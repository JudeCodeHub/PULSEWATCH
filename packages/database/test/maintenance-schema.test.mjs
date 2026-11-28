import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../prisma/migrations/20261128000000_add_maintenance_windows/migration.sql",
  import.meta.url,
);

test("maintenance storage enforces duration and tenant-safe monitor links", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /CHECK \("ends_at" > "starts_at"\)/u);
  assert.match(
    sql,
    /FOREIGN KEY \("workspace_id", "maintenance_id"\)[\s\S]*REFERENCES "maintenance_windows"\("workspace_id", "id"\)/u,
  );
  assert.match(
    sql,
    /FOREIGN KEY \("workspace_id", "monitor_id"\)[\s\S]*REFERENCES "monitors"\("workspace_id", "id"\)/u,
  );
  assert.match(sql, /PRIMARY KEY \("maintenance_id", "monitor_id"\)/u);
});
