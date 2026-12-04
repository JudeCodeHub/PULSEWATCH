import { PrismaPg } from "@prisma/adapter-pg";
import {
  AccountTokenPurpose,
  InvitationRole,
  Prisma,
  PrismaClient,
  WorkspaceRole,
} from "../generated/prisma/client.js";

export { AccountTokenPurpose, InvitationRole, Prisma, WorkspaceRole };
export type DatabaseClient = PrismaClient;
export {
  publishWorkspaceUpdateHint,
  WORKSPACE_UPDATE_CHANNEL,
  type WorkspaceUpdateHint,
} from "./workspace-update-hint.js";

export function createDatabaseClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export function isForeignKeyConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2003"
  );
}
