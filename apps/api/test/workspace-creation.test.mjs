import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceService } from "../dist/workspaces/workspace.service.js";

test("each workspace and its initial owner commit in one transaction", async () => {
  const memberships = [];
  let sequence = 0;
  const transaction = {
    workspace: {
      create: async ({ data }) => ({
        id: `workspace-${++sequence}`,
        ...data,
        createdAt: new Date(),
      }),
    },
    membership: {
      create: async ({ data }) => {
        memberships.push(data);
        return { workspaceId: data.workspaceId };
      },
    },
    auditLog: {
      create: async () => ({ id: "audit-id" }),
    },
  };
  let transactionCount = 0;
  const database = {
    db: {
      $transaction: async (work) => {
        transactionCount += 1;
        return work(transaction);
      },
    },
  };
  const service = new WorkspaceService(database);
  const first = await service.create("user-id", "First", "UTC", "request-1");
  const second = await service.create(
    "user-id",
    "Second",
    "Asia/Colombo",
    "request-2",
  );

  assert.notEqual(first.id, second.id);
  assert.equal(transactionCount, 2);
  assert.deepEqual(
    memberships.map(({ workspaceId, userId, role }) => ({
      workspaceId,
      userId,
      role,
    })),
    [
      { workspaceId: first.id, userId: "user-id", role: "OWNER" },
      { workspaceId: second.id, userId: "user-id", role: "OWNER" },
    ],
  );
});
