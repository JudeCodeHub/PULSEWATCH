import { createApp } from "./app.js";
import { loadEnvFile } from "node:process";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";

const SHUTDOWN_TIMEOUT_MS = 10_000;

function registerGracefulShutdown(app: Awaited<ReturnType<typeof createApp>>) {
  let shuttingDown = false;
  const shutdown = (signal: "SIGINT" | "SIGTERM") => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`Received ${signal}; draining connections and shutting down.`);
    const forced = globalThis.setTimeout(() => {
      console.error(
        `Graceful shutdown did not finish within ${SHUTDOWN_TIMEOUT_MS}ms; forcing exit.`,
      );
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    app
      .close()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        console.error("Error during graceful shutdown.", error);
        process.exit(1);
      })
      .finally(() => globalThis.clearTimeout(forced));
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

async function bootstrap() {
  try {
    loadEnvFile(new URL("../.env", import.meta.url));
  } catch (error: unknown) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw new Error("Unable to load API environment file.", { cause: error });
    }
  }
  const config = readApiEnvironment(process.env);
  const app = await createApp();
  registerGracefulShutdown(app);
  await app.listen(config.port, config.host);
}

bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof EnvironmentValidationError
      ? error.message
      : "API startup failed. Check service configuration and availability.",
  );
  process.exitCode = 1;
});
