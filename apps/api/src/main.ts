import { createApp } from "./app.js";
import { loadEnvFile } from "node:process";
import {
  EnvironmentValidationError,
  readApiEnvironment,
} from "@pulsewatch/config/server";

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
