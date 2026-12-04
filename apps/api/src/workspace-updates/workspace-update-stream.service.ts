import {
  Injectable,
  Logger,
  type MessageEvent,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { readApiEnvironment } from "@pulsewatch/config/server";
import {
  WORKSPACE_UPDATE_CHANNEL,
  type WorkspaceUpdateHint,
} from "@pulsewatch/database";
import { Client, type Notification } from "pg";
import { Observable, Subject, filter } from "rxjs";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const LIVE_ACCESS_RECHECK_MS = 5_000;

export async function hasLiveWorkspaceAccess(
  database: Pick<DatabaseService["db"], "session">,
  workspaceId: string,
  sessionId: string,
  userId: string,
  now = new Date(),
) {
  const session = await database.session.findFirst({
    where: {
      id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      user: {
        memberships: {
          some: { workspaceId, workspace: { deletingAt: null } },
        },
      },
    },
    select: { id: true },
  });
  return session !== null;
}

export function parseWorkspaceUpdateHint(
  payload: string | undefined,
): WorkspaceUpdateHint | null {
  try {
    const value: unknown = JSON.parse(payload ?? "");
    if (
      !value ||
      typeof value !== "object" ||
      !("version" in value) ||
      value.version !== 1 ||
      !("workspaceId" in value) ||
      typeof value.workspaceId !== "string" ||
      !("resource" in value) ||
      (value.resource !== "monitors" && value.resource !== "incidents") ||
      ("resourceId" in value && typeof value.resourceId !== "string")
    ) {
      return null;
    }
    return value as WorkspaceUpdateHint;
  } catch {
    return null;
  }
}

@Injectable()
export class WorkspaceUpdateStreamService
  implements OnModuleInit, OnApplicationShutdown
{
  private client?: Client;
  private readonly hints = new Subject<WorkspaceUpdateHint>();
  private readonly logger = new Logger(WorkspaceUpdateStreamService.name);

  constructor(private readonly database: DatabaseService) {}

  async onModuleInit() {
    const client = new Client({
      connectionString: readApiEnvironment(process.env).databaseUrl,
      application_name: "pulsewatch-api-updates",
    });
    client.on("notification", (notification: Notification) => {
      if (notification.channel !== WORKSPACE_UPDATE_CHANNEL) return;
      const hint = parseWorkspaceUpdateHint(notification.payload);
      if (hint) this.hints.next(hint);
    });
    client.on("error", () => {
      this.logger.error("Workspace update listener disconnected.");
    });
    await client.connect();
    await client.query(`LISTEN ${WORKSPACE_UPDATE_CHANNEL}`);
    this.client = client;
  }

  stream(
    workspaceId: string,
    sessionId: string,
    userId: string,
  ): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let checkingAccess = false;
      const updates = this.hints
        .pipe(filter((hint) => hint.workspaceId === workspaceId))
        .subscribe((hint) => subscriber.next({ type: "update", data: hint }));
      const heartbeat = globalThis.setInterval(
        () => subscriber.next({ type: "heartbeat", data: { version: 1 } }),
        15_000,
      );
      const validateAccess = async () => {
        if (checkingAccess || subscriber.closed) return;
        checkingAccess = true;
        try {
          const allowed = await hasLiveWorkspaceAccess(
            this.database.db,
            workspaceId,
            sessionId,
            userId,
          );
          if (!allowed) subscriber.complete();
        } catch {
          subscriber.complete();
        } finally {
          checkingAccess = false;
        }
      };
      const accessCheck = globalThis.setInterval(
        () => void validateAccess(),
        LIVE_ACCESS_RECHECK_MS,
      );
      subscriber.next({ type: "ready", data: { version: 1 } });
      void validateAccess();
      return () => {
        updates.unsubscribe();
        globalThis.clearInterval(heartbeat);
        globalThis.clearInterval(accessCheck);
      };
    });
  }

  async onApplicationShutdown() {
    this.hints.complete();
    await this.client?.end();
  }
}
