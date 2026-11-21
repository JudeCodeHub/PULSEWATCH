import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceRole } from "@pulsewatch/database";
import { MemberService } from "../dist/workspaces/member.service.js";

test("ownership transfer locks the workspace and preserves one owner", async () => {
  const updates = [];
  let locked = false;
  const transaction = {
    $executeRaw: async () => void (locked = true),
    membership: {
      findMany: async () => [
        { userId: "current-owner", role: WorkspaceRole.OWNER },
        { userId: "next-owner", role: WorkspaceRole.MEMBER },
      ],
      update: async ({ where, data }) => {
        assert.equal(locked, true);
        updates.push({
          userId: where.workspaceId_userId.userId,
          role: data.role,
        });
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new MemberService({
    db: { $transaction: async (work) => work(transaction) },
  });
  await service.transferOwnership(
    "workspace-id",
    "current-owner",
    "next-owner",
    "request-id",
  );

  assert.deepEqual(updates, [
    { userId: "current-owner", role: WorkspaceRole.ADMIN },
    { userId: "next-owner", role: WorkspaceRole.OWNER },
  ]);
});

test("a stale competing owner cannot transfer ownership", async () => {
  const service = new MemberService({
    db: {
      $transaction: async (work) =>
        work({
          $executeRaw: async () => 1,
          membership: {
            findMany: async () => [
              { userId: "former-owner", role: WorkspaceRole.ADMIN },
              { userId: "target", role: WorkspaceRole.MEMBER },
            ],
          },
        }),
    },
  });
  await assert.rejects(
    service.transferOwnership(
      "workspace-id",
      "former-owner",
      "target",
      "request-id",
    ),
    (error) => error.getStatus() === 403,
  );
});
