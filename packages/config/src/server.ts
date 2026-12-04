import { isIP } from "node:net";

type Environment = Readonly<Record<string, string | undefined>>;
export type NodeEnvironment = "development" | "test" | "production";

export class EnvironmentValidationError extends Error {
  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration: ${issues.join("; ")}.`);
    this.name = "EnvironmentValidationError";
  }
}

function nodeEnvironment(env: Environment, issues: string[]): NodeEnvironment {
  const value = env.NODE_ENV ?? "development";
  if (value === "development" || value === "test" || value === "production") {
    return value;
  }
  issues.push("NODE_ENV must be development, test or production");
  return "development";
}

function requiredUrl(
  env: Environment,
  key: "DATABASE_URL" | "REDIS_URL" | "WEB_ORIGIN",
  protocols: readonly string[],
  issues: string[],
): URL | undefined {
  const value = env[key];
  if (value === undefined || value.trim() === "") {
    issues.push(`${key} is required`);
    return undefined;
  }
  try {
    const url = new URL(value);
    if (
      /\s/.test(value) ||
      !protocols.includes(url.protocol) ||
      !url.hostname ||
      url.hash
    ) {
      throw new Error();
    }
    return url;
  } catch {
    // Never propagate parser messages, which can contain credentials or raw input.
    issues.push(`${key} must be a valid ${protocols.join("/")} URL`);
    return undefined;
  }
}

export function readApiEnvironment(env: Environment) {
  const issues: string[] = [];
  const nodeEnv = nodeEnvironment(env, issues);
  const portValue = env.PORT ?? "3001";
  const port = Number(portValue);
  if (!/^\d+$/.test(portValue) || port < 1 || port > 65535) {
    issues.push("PORT must be an integer between 1 and 65535");
  }
  const host = env.HOST ?? "127.0.0.1";
  const hostname = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
  if (!isIP(host) && !hostname.test(host)) {
    issues.push("HOST must be a hostname or IP address");
  }
  const database = requiredUrl(
    env,
    "DATABASE_URL",
    ["postgres:", "postgresql:"],
    issues,
  );
  if (database && (database.pathname === "" || database.pathname === "/")) {
    issues.push("DATABASE_URL must include a database name");
  }
  const redis = requiredUrl(env, "REDIS_URL", ["redis:", "rediss:"], issues);
  if (redis && !/^\/(?:\d+)?$|^$/.test(redis.pathname)) {
    issues.push("REDIS_URL database must be a nonnegative integer");
  }
  const metricsTokenValue = env.METRICS_TOKEN;
  if (metricsTokenValue !== undefined && metricsTokenValue.trim().length < 16) {
    issues.push("METRICS_TOKEN must be at least 16 characters when set");
  }
  if (issues.length) throw new EnvironmentValidationError(issues);

  return Object.freeze({
    nodeEnv,
    host,
    port,
    databaseUrl: database!.href,
    redisUrl: redis!.href,
    metricsToken: metricsTokenValue?.trim() || undefined,
  });
}

export function readWebEnvironment(env: Environment) {
  const issues: string[] = [];
  const nodeEnv = nodeEnvironment(env, issues);
  const url = requiredUrl(env, "WEB_ORIGIN", ["http:", "https:"], issues);
  if (
    url &&
    (url.username || url.password || url.pathname !== "/" || url.search)
  ) {
    issues.push(
      "WEB_ORIGIN must be an origin without credentials, path or query",
    );
  }
  if (issues.length) throw new EnvironmentValidationError(issues);
  return Object.freeze({ nodeEnv, origin: url!.origin });
}

export function readMonitorSecretEnvironment(env: Environment) {
  const issues: string[] = [];
  const activeValue = env.MONITOR_SECRET_ACTIVE_VERSION ?? "";
  const activeVersion = Number(activeValue);
  if (!/^\d+$/.test(activeValue) || activeVersion < 1) {
    issues.push("MONITOR_SECRET_ACTIVE_VERSION must be a positive integer");
  }

  let keys: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(env.MONITOR_SECRET_KEYS ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error();
    }
    keys = parsed as Record<string, string>;
    if (
      Object.entries(keys).length === 0 ||
      Object.entries(keys).some(
        ([version, key]) =>
          !/^\d+$/.test(version) ||
          Number(version) < 1 ||
          typeof key !== "string" ||
          Buffer.from(key, "base64").length !== 32,
      )
    ) {
      throw new Error();
    }
  } catch {
    issues.push(
      "MONITOR_SECRET_KEYS must map key versions to 32-byte base64 keys",
    );
  }
  if (activeVersion >= 1 && !(String(activeVersion) in keys)) {
    issues.push("MONITOR_SECRET_KEYS must contain the active version");
  }
  if (issues.length) throw new EnvironmentValidationError(issues);
  return Object.freeze({ activeVersion, keys: Object.freeze({ ...keys }) });
}
