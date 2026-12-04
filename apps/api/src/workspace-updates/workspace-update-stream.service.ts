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
import { Observable, Subject, filter, interval, map, merge } from "rxjs";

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

  stream(workspaceId: string): Observable<MessageEvent> {
    const updates = this.hints.pipe(
      filter((hint) => hint.workspaceId === workspaceId),
      map((hint) => ({ type: "update", data: hint }) satisfies MessageEvent),
    );
    const heartbeats = interval(15_000).pipe(
      map(
        () =>
          ({ type: "heartbeat", data: { version: 1 } }) satisfies MessageEvent,
      ),
    );
    return merge(
      new Observable<MessageEvent>((subscriber) => {
        subscriber.next({ type: "ready", data: { version: 1 } });
        subscriber.complete();
      }),
      updates,
      heartbeats,
    );
  }

  async onApplicationShutdown() {
    this.hints.complete();
    await this.client?.end();
  }
}
