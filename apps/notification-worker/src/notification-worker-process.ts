import type { DatabaseClient } from "@pulsewatch/database";
import {
  claimNextDelivery,
  releaseDeliveryClaim,
  type ClaimedDelivery,
} from "./delivery-claim.js";

const IDLE_DELAY_MS = 1_000;
const UNAVAILABLE_RETRY_MS = 30_000;

interface WorkerSignals {
  once(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

export async function runNotificationWorker(options: {
  database: DatabaseClient;
  processDelivery(claim: ClaimedDelivery): Promise<void>;
  signals: WorkerSignals;
  log(message: string): void;
  idleDelayMs?: number;
}) {
  let stopping = false;
  const stop = () => void (stopping = true);
  options.signals.once("SIGINT", stop);
  options.signals.once("SIGTERM", stop);
  options.log("Notification worker started.");
  try {
    while (!stopping) {
      const claim = await claimNextDelivery(options.database);
      if (!claim) {
        await new Promise((resolve) =>
          setTimeout(resolve, options.idleDelayMs ?? IDLE_DELAY_MS),
        );
        continue;
      }
      try {
        await options.processDelivery(claim);
      } catch {
        await releaseDeliveryClaim(
          options.database,
          claim,
          new Date(Date.now() + UNAVAILABLE_RETRY_MS),
        );
      }
    }
  } finally {
    options.signals.off("SIGINT", stop);
    options.signals.off("SIGTERM", stop);
    options.log("Notification worker stopped.");
  }
}
