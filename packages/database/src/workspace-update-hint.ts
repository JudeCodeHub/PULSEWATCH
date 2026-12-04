import { Prisma } from "../generated/prisma/client.js";

export const WORKSPACE_UPDATE_CHANNEL = "pulsewatch_workspace_updates";

export interface WorkspaceUpdateHint {
  version: 1;
  workspaceId: string;
  resource: "monitors" | "incidents";
  resourceId?: string;
}

type HintTransaction = Pick<Prisma.TransactionClient, "$executeRaw">;

export async function publishWorkspaceUpdateHint(
  transaction: HintTransaction,
  hint: Omit<WorkspaceUpdateHint, "version">,
) {
  const payload = JSON.stringify({ version: 1, ...hint });
  await transaction.$executeRaw(
    Prisma.sql`SELECT pg_notify(${WORKSPACE_UPDATE_CHANNEL}, ${payload})`,
  );
}
