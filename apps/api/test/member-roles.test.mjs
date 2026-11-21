import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceRole } from "@pulsewatch/database";
import { MemberService } from "../dist/workspaces/member.service.js";

function serviceFor(targetRole) {
  const database = {
    db: {
      membership: {
        findUnique: async () => ({ role: targetRole }),
        findMany: async () => [],
      },
      $transaction: async (work) =>
        work({
          membership: {
            update: async ({ data }) => ({
              userId: "target-id",
              role: data.role,
              createdAt: new Date(),
            }),
          },
          auditLog: { create: async () => ({ id: "audit-id" }) },
        }),
    },
  };
  return new MemberService(database);
}

test("admins cannot grant admin or modify owner/admin memberships", async () => {
  for (const [targetRole, nextRole] of [
    [WorkspaceRole.MEMBER, WorkspaceRole.ADMIN],
    [WorkspaceRole.ADMIN, WorkspaceRole.MEMBER],
    [WorkspaceRole.OWNER, WorkspaceRole.MEMBER],
  ]) {
    await assert.rejects(
      serviceFor(targetRole).updateRole(
        "workspace-id",
        "target-id",
        "admin-id",
        WorkspaceRole.ADMIN,
        nextRole,
        "request-id",
      ),
      (error) => error.getStatus() === 403,
    );
  }
});

test("owners can manage non-owner roles but cannot alter ownership", async () => {
  const changed = await serviceFor(WorkspaceRole.MEMBER).updateRole(
    "workspace-id",
    "target-id",
    "owner-id",
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    "request-id",
  );
  assert.equal(changed.role, WorkspaceRole.ADMIN);

  await assert.rejects(
    serviceFor(WorkspaceRole.OWNER).updateRole(
      "workspace-id",
      "owner-id",
      "owner-id",
      WorkspaceRole.OWNER,
      WorkspaceRole.MEMBER,
      "request-id",
    ),
    (error) => error.getStatus() === 403,
  );
});
