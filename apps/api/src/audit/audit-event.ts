import type { Prisma } from "@pulsewatch/database";

const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]*$/;

export interface AuditEventInput {
  workspaceId: string;
  actorId?: string;
  action: string;
  resourceType: string;
  resourceId: string;
  changedFields?: readonly string[];
  requestId: string;
}

export async function appendAuditEvent(
  transaction: Prisma.TransactionClient,
  input: AuditEventInput,
): Promise<void> {
  const changedFields = [...new Set(input.changedFields ?? [])].sort();
  for (const name of [input.action, input.resourceType, ...changedFields]) {
    if (!NAME_PATTERN.test(name))
      throw new TypeError("Invalid audit field name");
  }

  await transaction.auditLog.create({
    data: {
      workspaceId: input.workspaceId,
      actorId: input.actorId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      changedFields,
      metadata: {},
      requestId: input.requestId,
    },
    select: { id: true },
  });
}
