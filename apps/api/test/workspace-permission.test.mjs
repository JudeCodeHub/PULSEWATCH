import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceRole } from "@pulsewatch/database";
import {
  roleHasPermission,
  WorkspacePermission,
} from "../dist/workspaces/workspace-permission.guard.js";

test("workspace roles follow the PRD permission matrix", () => {
  const allowed = {
    OWNER: Object.values(WorkspacePermission),
    ADMIN: [
      WorkspacePermission.READ,
      WorkspacePermission.MANAGE_MONITORS,
      WorkspacePermission.MANAGE_INCIDENTS,
      WorkspacePermission.MANAGE_CONFIGURATION,
      WorkspacePermission.MANAGE_MEMBERS,
    ],
    MEMBER: [
      WorkspacePermission.READ,
      WorkspacePermission.MANAGE_MONITORS,
      WorkspacePermission.MANAGE_INCIDENTS,
    ],
    VIEWER: [WorkspacePermission.READ],
  };

  for (const role of Object.values(WorkspaceRole)) {
    for (const permission of Object.values(WorkspacePermission)) {
      assert.equal(
        roleHasPermission(role, permission),
        allowed[role].includes(permission),
        `${role} ${permission}`,
      );
    }
  }
});
