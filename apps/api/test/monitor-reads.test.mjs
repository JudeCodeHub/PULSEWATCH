import assert from "node:assert/strict";
import test from "node:test";
import { MonitorService } from "../dist/monitors/monitor.service.js";

test("monitor lists stay tenant scoped and return masked secret metadata", async () => {
  let query;
  const service = new MonitorService({
    db: {
      monitor: {
        findMany: async (input) => {
          query = input;
          return [
            { id: "monitor-1", name: "API", secret: { keyVersion: 2 } },
            { id: "monitor-2", name: "Web", secret: null },
          ];
        },
      },
    },
  });
  const result = await service.list("workspace-a", {
    search: "api",
    tags: ["production"],
    health: "HEALTHY",
    sort: "name",
    direction: "asc",
    limit: 1,
  });
  assert.equal(query.where.workspaceId, "workspace-a");
  assert.equal(query.where.deletedAt, null);
  assert.equal(query.take, 2);
  assert.deepEqual(query.select.secret, { select: { keyVersion: true } });
  assert.equal(result.items[0].hasCustomHeaders, true);
  assert.equal(result.items[0].headerKeyVersion, 2);
  assert.equal("secret" in result.items[0], false);
  assert.equal(result.nextCursor, "monitor-1");
});

test("monitor detail uses workspace and monitor identifiers without ciphertext", async () => {
  let query;
  const service = new MonitorService({
    db: {
      monitor: {
        findFirst: async (input) => {
          query = input;
          return { id: "monitor-a", workspaceId: "workspace-a", secret: null };
        },
      },
    },
  });
  const result = await service.detail("workspace-a", "monitor-a");
  assert.deepEqual(query.where, {
    id: "monitor-a",
    workspaceId: "workspace-a",
    deletedAt: null,
  });
  assert.deepEqual(query.select.secret, { select: { keyVersion: true } });
  assert.equal(result.hasCustomHeaders, false);
  assert.equal("encryptedHeaders" in result, false);
});
