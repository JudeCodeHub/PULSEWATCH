import type { DatabaseClient } from "@pulsewatch/database";
import {
  dispatchNextRunEvent,
  pollRunOutbox,
  type RunDispatchDelivery,
} from "./outbox-dispatcher.js";

export async function runOutboxDispatchRole(options: {
  database: Pick<DatabaseClient, "$transaction">;
  deliver: RunDispatchDelivery;
  signal: AbortSignal;
}): Promise<void> {
  await pollRunOutbox({
    signal: options.signal,
    dispatch: () => dispatchNextRunEvent(options.database, options.deliver),
  });
}
