import type { DatabaseClient } from "@pulsewatch/database";
import {
  dispatchNextRunEvent,
  pollRunOutbox,
  readOutboxBacklogMetrics,
  type RunDispatchDelivery,
} from "./outbox-dispatcher.js";

export async function runOutboxDispatchRole(options: {
  database: Pick<DatabaseClient, "$transaction" | "$queryRaw">;
  deliver: RunDispatchDelivery;
  signal: AbortSignal;
  observe?: (metrics: {
    pendingCount: number;
    dueCount: number;
    oldestAgeMs: number;
  }) => void | Promise<void>;
}): Promise<void> {
  await pollRunOutbox({
    signal: options.signal,
    dispatch: () => dispatchNextRunEvent(options.database, options.deliver),
    ...(options.observe
      ? {
          observe: async () =>
            options.observe!(await readOutboxBacklogMetrics(options.database)),
        }
      : {}),
  });
}
