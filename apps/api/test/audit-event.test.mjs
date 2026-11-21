import assert from "node:assert/strict";
import test from "node:test";

import { appendAuditEvent } from "../dist/audit/audit-event.js";

test("audit events store field names without supplied secret values", async () => {
  let written;
  const transaction = {
    auditLog: { create: async (query) => void (written = query.data) },
  };

  await appendAuditEvent(transaction, {
    workspaceId: "workspace-id",
    actorId: "actor-id",
    action: "monitor.updated",
    resourceType: "monitor",
    resourceId: "monitor-id",
    changedFields: ["url", "headers", "url"],
    requestId: "request-id",
    metadata: { authorization: "Bearer secret" },
  });

  assert.deepEqual(written.changedFields, ["headers", "url"]);
  assert.deepEqual(written.metadata, {});
  assert.doesNotMatch(JSON.stringify(written), /Bearer secret/);
});
