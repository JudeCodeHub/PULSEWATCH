import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { readApiEnvironment } from "@pulsewatch/config/server";
import { Redis } from "ioredis";

const PING_TIMEOUT_MS = 1_000;

/**
 * A dedicated, minimal Redis client used only to answer "is Redis
 * reachable right now" for the web app's monitoring-delay banner
 * (PW-208, PRD §13 "Redis unavailable" row). Deliberately separate from
 * RequestThrottleService's client: that one already fails open on any
 * Redis error for rate limiting, and this probe must keep working
 * (and keep reporting accurately) independent of that client's state.
 */
@Injectable()
export class RedisHealthService implements OnApplicationShutdown {
  private readonly redis = new Redis(readApiEnvironment(process.env).redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
  });

  async isAvailable(): Promise<boolean> {
    try {
      if (this.redis.status === "wait") await this.redis.connect();
      const timeout = new Promise<never>((_resolve, reject) => {
        setTimeout(
          () => reject(new Error("Redis ping timed out.")),
          PING_TIMEOUT_MS,
        );
      });
      await Promise.race([this.redis.ping(), timeout]);
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.status === "ready") await this.redis.quit();
    else this.redis.disconnect();
  }
}
