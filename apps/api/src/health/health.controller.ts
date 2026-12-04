import { Controller, Get, HttpException, HttpStatus } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
// Runtime import is required for Nest dependency injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";

const READINESS_CHECK_TIMEOUT_MS = 2_000;

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: NodeJS.Timeout;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("READINESS_CHECK_TIMEOUT")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

@ApiTags("Operations")
@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Reflects process health only: if this handler can run at all, the
   * process is alive. It never touches a dependency, so an outage
   * elsewhere must never make liveness fail and trigger a pointless
   * restart.
   */
  @Get("live")
  @ApiOperation({ summary: "Liveness probe" })
  live(): { status: "ok" } {
    return { status: "ok" };
  }

  /**
   * PostgreSQL is the only required dependency for readiness (PRD §12):
   * Redis backs rate limiting, which already fails open, so it must not
   * fail readiness too.
   */
  @Get("ready")
  @ApiOperation({ summary: "Readiness probe" })
  async ready(): Promise<{ status: "ok" }> {
    try {
      await withTimeout(
        this.database.db.$queryRaw`SELECT 1`,
        READINESS_CHECK_TIMEOUT_MS,
      );
    } catch {
      throw new HttpException(
        {
          code: "DEPENDENCY_UNAVAILABLE",
          message: "A required dependency is unavailable.",
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return { status: "ok" };
  }
}
