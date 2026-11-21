import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceRole } from "@pulsewatch/database";
import { SessionService } from "../dist/auth/session.service.js";
import { WorkspaceAuthorizationService } from "../dist/workspaces/workspace-authorization.service.js";
import {
  WorkspacePermission,
  WorkspacePermissionGuard,
} from "../dist/workspaces/workspace-permission.guard.js";

const tenantA = "019abf24-1732-7b8f-a7be-5c0b46d732aa";
const tenantB = "019abf24-5dc6-785b-a493-d749c1290fa3";
const monitorB = "019abf24-6ec7-785b-a493-d749c1290fa4";

test("tenant A cannot guess tenant B workspace or nested resource IDs", async () => {
  const database = {
    db: {
      membership: {
        findFirst: async ({ where }) =>
          where.workspaceId === tenantA
            ? { role: "MEMBER", workspace: { id: tenantA } }
            : null,
      },
      monitor: { findFirst: async () => null },
    },
  };
  const authorization = new WorkspaceAuthorizationService(database);

  for (const operation of [
    () => authorization.requireMembership("tenant-a-user", tenantB),
    () => authorization.requireMonitor("tenant-a-user", tenantA, monitorB),
  ]) {
    await assert.rejects(operation, (error) => {
      assert.equal(error.getStatus(), 404);
      assert.deepEqual(error.getResponse(), {
        code: "RESOURCE_NOT_FOUND",
        message: "Resource not found.",
      });
      assert.doesNotMatch(
        JSON.stringify(error.getResponse()),
        /tenant|monitor/i,
      );
      return true;
    });
  }
});

test("viewer writes are rejected with a sanitized error", () => {
  const guard = new WorkspacePermissionGuard({
    getAllAndOverride: () => WorkspacePermission.MANAGE_MONITORS,
  });
  const context = {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({
      getRequest: () => ({ workspaceAccess: { role: WorkspaceRole.VIEWER } }),
    }),
  };

  assert.throws(
    () => guard.canActivate(context),
    (error) => {
      assert.equal(error.getStatus(), 403);
      assert.deepEqual(error.getResponse(), {
        code: "INSUFFICIENT_WORKSPACE_PERMISSION",
        message: "You do not have permission to perform this operation.",
      });
      return true;
    },
  );
});

test("revoked sessions cannot authenticate", async () => {
  let sessionWhere;
  const sessions = new SessionService({
    db: {
      session: {
        findFirst: async ({ where }) => {
          sessionWhere = where;
          return null;
        },
      },
    },
  });

  await assert.rejects(
    sessions.authenticate(`pulsewatch_session=${"A".repeat(43)}`),
    (error) => {
      assert.equal(error.getStatus(), 401);
      assert.deepEqual(error.getResponse(), {
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required.",
      });
      assert.equal(sessionWhere.revokedAt, null);
      return true;
    },
  );
});
