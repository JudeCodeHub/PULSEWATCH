import assert from "node:assert/strict";
import test from "node:test";

import { InvitationRole } from "@pulsewatch/database";
import {
  hashInvitationToken,
  InvitationService,
} from "../dist/workspaces/invitation.service.js";

test("invitations reserve a seat for seven days and store only a token hash", async () => {
  let saved;
  const transaction = {
    $executeRaw: async () => 1,
    membership: { count: async () => 3 },
    invitation: {
      findUnique: async () => null,
      count: async () => 2,
      create: async ({ data }) => {
        saved = data;
        return { id: "invitation-id", expiresAt: data.expiresAt };
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new InvitationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  const now = new Date("2026-11-21T00:00:00.000Z");
  const result = await service.create(
    "workspace-id",
    "admin-id",
    "member@example.com",
    InvitationRole.MEMBER,
    "request-id",
    now,
  );

  assert.equal(saved.tokenHash, hashInvitationToken(result.token));
  assert.notEqual(saved.tokenHash, result.token);
  assert.equal(result.expiresAt.toISOString(), "2026-11-28T00:00:00.000Z");
});

test("member and reserved invitation seats cannot exceed ten", async () => {
  const transaction = {
    $executeRaw: async () => 1,
    membership: { count: async () => 8 },
    invitation: { findUnique: async () => null, count: async () => 2 },
  };
  const service = new InvitationService({
    db: { $transaction: async (work) => work(transaction) },
  });

  await assert.rejects(
    service.create(
      "workspace-id",
      "admin-id",
      "member@example.com",
      InvitationRole.VIEWER,
      "request-id",
    ),
    (error) =>
      error.getStatus() === 409 &&
      error.getResponse().code === "WORKSPACE_MEMBER_LIMIT_REACHED",
  );
});

test("duplicate invitations are resend-throttled instead of multiplied", async () => {
  const now = new Date("2026-11-21T00:00:30.000Z");
  const transaction = {
    $executeRaw: async () => 1,
    invitation: {
      findUnique: async () => ({
        id: "invitation-id",
        acceptedAt: null,
        expiresAt: new Date("2026-11-28T00:00:00.000Z"),
        lastSentAt: new Date("2026-11-21T00:00:00.000Z"),
      }),
    },
  };
  const service = new InvitationService({
    db: { $transaction: async (work) => work(transaction) },
  });

  await assert.rejects(
    service.create(
      "workspace-id",
      "admin-id",
      "member@example.com",
      InvitationRole.MEMBER,
      "request-id",
      now,
    ),
    (error) =>
      error.getStatus() === 429 &&
      error.getResponse().code === "INVITATION_RESEND_THROTTLED",
  );
});

test("revocation removes the pending token in the same transaction", async () => {
  let deletedWhere;
  const transaction = {
    invitation: {
      deleteMany: async ({ where }) => {
        deletedWhere = where;
        return { count: 1 };
      },
    },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const service = new InvitationService({
    db: { $transaction: async (work) => work(transaction) },
  });
  await service.revoke(
    "workspace-id",
    "invitation-id",
    "admin-id",
    "request-id",
  );
  assert.deepEqual(deletedWhere, {
    id: "invitation-id",
    workspaceId: "workspace-id",
    acceptedAt: null,
  });
});
