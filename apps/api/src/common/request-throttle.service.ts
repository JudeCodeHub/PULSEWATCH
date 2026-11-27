import { createHash } from "node:crypto";
import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { readApiEnvironment } from "@pulsewatch/config/server";
import { Redis } from "ioredis";

const WINDOW_MS = 60_000;
const SCRIPT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then redis.call("PEXPIRE", KEYS[1], ARGV[1]) end
return {count, redis.call("PTTL", KEYS[1])}
`;
const COOLDOWN_SCRIPT = `
local created = redis.call("SET", KEYS[1], "1", "PX", ARGV[1], "NX")
if created then return {1, tonumber(ARGV[1])} end
return {0, redis.call("PTTL", KEYS[1])}
`;

type LimitKind = "read" | "write";

interface ThrottleRequest {
  method: string;
  ip?: string;
  socket: { remoteAddress?: string };
  requestId?: string;
}

interface ThrottleResponse {
  setHeader(name: string, value: string): void;
  status(code: number): ThrottleResponse;
  json(body: object): void;
}

export async function checkRedisLimit(
  redis: Pick<Redis, "eval">,
  key: string,
  limit: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const result = (await redis.eval(SCRIPT, 1, key, WINDOW_MS)) as [
    number,
    number,
  ];
  return {
    allowed: result[0] <= limit,
    retryAfter: Math.max(1, Math.ceil(result[1] / 1_000)),
  };
}

export async function claimRedisCooldown(
  redis: Pick<Redis, "eval">,
  key: string,
  cooldownMs: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const result = (await redis.eval(COOLDOWN_SCRIPT, 1, key, cooldownMs)) as [
    number,
    number,
  ];
  return {
    allowed: result[0] === 1,
    retryAfter: Math.max(1, Math.ceil(result[1] / 1_000)),
  };
}

function positiveInteger(value: string | undefined, fallback: number): number {
  return value && /^\d+$/.test(value) && Number(value) > 0
    ? Number(value)
    : fallback;
}

@Injectable()
export class RequestThrottleService implements OnApplicationShutdown {
  private readonly redis = new Redis(readApiEnvironment(process.env).redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
  });
  private readonly limits: Record<LimitKind, number> = {
    read: positiveInteger(process.env.RATE_LIMIT_READ_PER_MINUTE, 300),
    write: positiveInteger(process.env.RATE_LIMIT_WRITE_PER_MINUTE, 60),
  };

  async check(scope: string, identity: string, limit: number) {
    if (this.redis.status === "wait") await this.redis.connect();
    const identityHash = createHash("sha256")
      .update(identity)
      .digest("hex")
      .slice(0, 32);
    return checkRedisLimit(
      this.redis,
      `pulsewatch:rate:${scope}:${identityHash}`,
      limit,
    );
  }

  async claimCooldown(scope: string, identity: string, cooldownMs: number) {
    if (this.redis.status === "wait") await this.redis.connect();
    const identityHash = createHash("sha256")
      .update(identity)
      .digest("hex")
      .slice(0, 32);
    return claimRedisCooldown(
      this.redis,
      `pulsewatch:cooldown:${scope}:${identityHash}`,
      cooldownMs,
    );
  }

  middleware() {
    return async (
      request: ThrottleRequest,
      response: ThrottleResponse,
      next: () => void,
    ): Promise<void> => {
      const kind: LimitKind = ["GET", "HEAD", "OPTIONS"].includes(
        request.method.toUpperCase(),
      )
        ? "read"
        : "write";
      const identity = request.ip ?? request.socket.remoteAddress ?? "unknown";
      try {
        const decision = await this.check(kind, identity, this.limits[kind]);
        if (!decision.allowed) {
          response.setHeader("Retry-After", String(decision.retryAfter));
          response.status(429).json({
            code: "RATE_LIMIT_EXCEEDED",
            message: "Too many requests. Try again later.",
            requestId: request.requestId,
          });
          return;
        }
      } catch {
        // Redis is supporting infrastructure; API availability fails open here.
      }
      next();
    };
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.status === "ready") await this.redis.quit();
    else this.redis.disconnect();
  }
}
