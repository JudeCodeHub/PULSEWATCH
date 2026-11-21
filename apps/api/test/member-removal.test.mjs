import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceRole } from "@pulsewatch/database";
import { MemberService } from "../dist/workspaces/member.service.js";
import { WorkspaceAuthorizationService } from "../dist/workspaces/workspace-authorization.service.js";

test("removing a member immediately revokes access and emits a hint", async () => {
  let memberExists = true;
  let hint;
  const transaction = {
    membership: {
      findUnique: async () => ({ role: WorkspaceRole.MEMBER }),
      delete: async () => void (memberExists = false),
    },
    outboxEvent: {
      create: async ({ data }) => {
        hint = data;
        return { id: "event-id" };
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const database = {
    db: {
      $transaction: async (work) => work(transaction),
      membership: {
        findFirst: async () =>
          memberExists ? { role: WorkspaceRole.MEMBER } : null,
      },
    },
  };
  await new MemberService(database).remove(
    "019abf24-1732-7b8f-a7be-5c0b46d732aa",
    "019abf24-5dc6-785b-a493-d749c1290fa3",
    "owner-id",
    WorkspaceRole.OWNER,
    "request-id",
  );

  assert.equal(hint.kind, "workspace.membership-revoked");
  assert.equal(hint.payload.userId, "019abf24-5dc6-785b-a493-d749c1290fa3");
  await assert.rejects(
    new WorkspaceAuthorizationService(database).requireMembership(
      "019abf24-5dc6-785b-a493-d749c1290fa3",
      "019abf24-1732-7b8f-a7be-5c0b46d732aa",
    ),
    (error) => error.getStatus() === 404,
  );
});

test("admins cannot remove owners or admins", async () => {
  for (const role of [WorkspaceRole.OWNER, WorkspaceRole.ADMIN]) {
    const service = new MemberService({
      db: {
        $transaction: async (work) =>
          work({ membership: { findUnique: async () => ({ role }) } }),
      },
    });
    await assert.rejects(
      service.remove(
        "workspace-id",
        "target-id",
        "admin-id",
        WorkspaceRole.ADMIN,
        "request-id",
      ),
      (error) => error.getStatus() === 403,
    );
  }
});
