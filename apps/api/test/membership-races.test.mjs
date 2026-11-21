import assert from "node:assert/strict";
import test from "node:test";

import { InvitationRole, WorkspaceRole } from "@pulsewatch/database";
import { InvitationService } from "../dist/workspaces/invitation.service.js";
import { MemberService } from "../dist/workspaces/member.service.js";

test("concurrent acceptance consumes one invitation only once", async () => {
  let consumed = false;
  let memberships = 0;
  const invitationAudits = [];
  const transaction = {
    user: {
      findUnique: async () => ({
        normalizedEmail: "member@example.com",
        verifiedAt: new Date(),
      }),
    },
    invitation: {
      findUnique: async () => ({
        id: "invitation-id",
        workspaceId: "workspace-id",
        email: "member@example.com",
        role: InvitationRole.MEMBER,
        acceptedAt: null,
        expiresAt: new Date("2026-11-28T00:00:00.000Z"),
      }),
      updateMany: async () => {
        if (consumed) return { count: 0 };
        consumed = true;
        return { count: 1 };
      },
    },
    membership: { create: async () => void (memberships += 1) },
    auditLog: {
      create: async ({ data }) => {
        invitationAudits.push(data);
        return { id: "audit-id" };
      },
    },
  };
  const service = new InvitationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const results = await Promise.allSettled([
    service.accept("user-id", "A".repeat(43), "request-1"),
    service.accept("user-id", "A".repeat(43), "request-2"),
  ]);

  assert.equal(
    results.filter(({ status }) => status === "fulfilled").length,
    1,
  );
  assert.equal(memberships, 1);
  assert.deepEqual(invitationAudits[0].changedFields, ["acceptedAt"]);
  assert.deepEqual(invitationAudits[0].metadata, {});
  assert.doesNotMatch(JSON.stringify(invitationAudits), /token|password/i);
});

test("competing ownership transfers leave exactly one owner", async () => {
  const roles = new Map([
    ["owner", WorkspaceRole.OWNER],
    ["member-a", WorkspaceRole.MEMBER],
    ["member-b", WorkspaceRole.MEMBER],
  ]);
  let queue = Promise.resolve();
  const transaction = {
    $executeRaw: async () => 1,
    membership: {
      findMany: async ({ where }) =>
        where.userId.in.map((userId) => ({ userId, role: roles.get(userId) })),
      update: async ({ where, data }) =>
        void roles.set(where.workspaceId_userId.userId, data.role),
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const database = {
    db: {
      $transaction: async (work) => {
        const previous = queue;
        let release;
        queue = new Promise((resolve) => void (release = resolve));
        await previous;
        try {
          return await work(transaction);
        } finally {
          release();
        }
      },
    },
  };
  const service = new MemberService(database);
  const results = await Promise.allSettled([
    service.transferOwnership("workspace", "owner", "member-a", "request-1"),
    service.transferOwnership("workspace", "owner", "member-b", "request-2"),
  ]);

  assert.equal(
    results.filter(({ status }) => status === "fulfilled").length,
    1,
  );
  assert.equal(
    [...roles.values()].filter((role) => role === WorkspaceRole.OWNER).length,
    1,
  );
});

test("invitation and role audit records contain names, not secret values", async () => {
  const audits = [];
  const database = {
    db: {
      membership: { findUnique: async () => ({ role: WorkspaceRole.MEMBER }) },
      $transaction: async (work) =>
        work({
          membership: {
            update: async ({ data }) => ({
              userId: "member-id",
              role: data.role,
              createdAt: new Date(),
            }),
          },
          auditLog: {
            create: async ({ data }) => {
              audits.push(data);
              return { id: "audit-id" };
            },
          },
        }),
    },
  };
  await new MemberService(database).updateRole(
    "workspace-id",
    "member-id",
    "owner-id",
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    "request-id",
  );

  assert.deepEqual(audits[0].changedFields, ["role"]);
  assert.deepEqual(audits[0].metadata, {});
  assert.doesNotMatch(JSON.stringify(audits), /password|token|authorization/i);
});
