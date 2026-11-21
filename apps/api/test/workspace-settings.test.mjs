import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceService } from "../dist/workspaces/workspace.service.js";

test("workspace timezone updates validate IANA names and write atomically", async () => {
  const writes = [];
  const transaction = {
    workspace: {
      update: async ({ where, data }) => ({
        id: where.id,
        name: "Operations",
        timezone: data.timezone,
        createdAt: new Date(),
      }),
    },
    auditLog: {
      create: async ({ data }) => void writes.push(data),
    },
  };
  const service = new WorkspaceService({
    db: { $transaction: async (work) => work(transaction) },
  });

  const workspace = await service.updateSettings(
    "workspace-id",
    "admin-id",
    "Asia/Colombo",
    "request-id",
  );
  assert.equal(workspace.timezone, "Asia/Colombo");
  assert.deepEqual(writes[0].changedFields, ["timezone"]);

  await assert.rejects(
    service.updateSettings(
      "workspace-id",
      "admin-id",
      "Not/A_Timezone",
      "request-id",
    ),
    (error) =>
      error.getStatus() === 400 &&
      error.getResponse().code === "INVALID_TIMEZONE",
  );
});
