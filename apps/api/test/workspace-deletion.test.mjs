import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceService } from "../dist/workspaces/workspace.service.js";

test("confirmed owner deletion tombstones immediately and schedules purge", async () => {
  let tombstone;
  let purge;
  const transaction = {
    $executeRaw: async () => 1,
    workspace: {
      findUnique: async () => ({
        name: "Operations",
        deletingAt: null,
        memberships: [{ userId: "owner-id" }],
      }),
      update: async ({ data }) => void (tombstone = data.deletingAt),
    },
    outboxEvent: {
      create: async ({ data }) => {
        purge = data;
        return { id: "event-id" };
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new WorkspaceService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const now = new Date("2026-11-21T00:00:00.000Z");
  await service.tombstone(
    "workspace-id",
    "owner-id",
    "Operations",
    "request-id",
    now,
  );

  assert.equal(tombstone, now);
  assert.equal(purge.kind, "workspace.purge-requested");
  assert.equal(purge.payload.purgeBy, "2026-11-22T00:00:00.000Z");
});

test("workspace deletion requires the exact typed name", async () => {
  const service = new WorkspaceService({
    db: {
      $transaction: async (work) =>
        work({
          $executeRaw: async () => 1,
          workspace: {
            findUnique: async () => ({
              name: "Operations",
              deletingAt: null,
              memberships: [{ userId: "owner-id" }],
            }),
          },
        }),
    },
  });
  await assert.rejects(
    service.tombstone("workspace-id", "owner-id", "operations", "request-id"),
    (error) =>
      error.getStatus() === 400 &&
      error.getResponse().code === "WORKSPACE_NAME_CONFIRMATION_MISMATCH",
  );
});
