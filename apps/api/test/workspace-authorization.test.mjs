import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceAuthorizationService } from "../dist/workspaces/workspace-authorization.service.js";

const workspaceId = "019abf24-1732-7b8f-a7be-5c0b46d732aa";
const monitorId = "019abf24-5dc6-785b-a493-d749c1290fa3";

test("nonmembers receive a generic not-found response", async () => {
  const database = {
    db: { membership: { findFirst: async () => null } },
  };
  const service = new WorkspaceAuthorizationService(database);
  await assert.rejects(
    service.requireMembership("outsider-id", workspaceId),
    (error) =>
      error.getStatus() === 404 &&
      error.getResponse().code === "RESOURCE_NOT_FOUND",
  );
});

test("nested resource lookup always includes workspace ownership", async () => {
  let monitorWhere;
  const database = {
    db: {
      membership: {
        findFirst: async () => ({
          role: "MEMBER",
          workspace: {
            id: workspaceId,
            name: "Workspace",
            timezone: "UTC",
            createdAt: new Date(),
          },
        }),
      },
      monitor: {
        findFirst: async ({ where }) => {
          monitorWhere = where;
          return { id: monitorId, workspaceId };
        },
      },
    },
  };
  const service = new WorkspaceAuthorizationService(database);
  await service.requireMonitor("member-id", workspaceId, monitorId);
  assert.deepEqual(monitorWhere, {
    id: monitorId,
    workspaceId,
    deletedAt: null,
  });
});
