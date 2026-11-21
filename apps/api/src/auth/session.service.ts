import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
// Nest needs this value import for emitted dependency-injection metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DatabaseService } from "../database/database.service.js";
import { hashSessionToken, SESSION_COOKIE_NAME } from "./login.service.js";

const unauthorized = {
  code: "AUTHENTICATION_REQUIRED",
  message: "Authentication is required.",
} as const;

export interface AuthenticatedSession {
  id: string;
  userId: string;
  expiresAt: Date;
  reauthenticatedAt: Date | null;
}

export interface SessionRequest {
  headers: Record<string, string | string[] | undefined> & { cookie?: string };
  requestId?: string;
  session?: AuthenticatedSession;
}

export function sessionTokenFromCookie(
  cookieHeader?: string,
): string | undefined {
  for (const pair of cookieHeader?.split(";") ?? []) {
    const separator = pair.indexOf("=");
    if (separator < 0) continue;
    if (pair.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      const value = pair.slice(separator + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
    }
  }
  return undefined;
}

@Injectable()
export class SessionService {
  constructor(private readonly database: DatabaseService) {}

  async authenticate(cookieHeader?: string, now = new Date()) {
    const token = sessionTokenFromCookie(cookieHeader);
    const session = token
      ? await this.database.db.session.findFirst({
          where: {
            tokenHash: hashSessionToken(token),
            revokedAt: null,
            expiresAt: { gt: now },
          },
          select: {
            id: true,
            userId: true,
            expiresAt: true,
            reauthenticatedAt: true,
          },
        })
      : null;
    if (!session) throw new UnauthorizedException(unauthorized);
    return session;
  }

  async logout(sessionId: string, now = new Date()): Promise<void> {
    await this.database.db.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async list(userId: string, currentSessionId: string) {
    const sessions = await this.database.db.session.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        createdAt: true,
        expiresAt: true,
        revokedAt: true,
      },
    });
    return sessions.map((session) => ({
      ...session,
      current: session.id === currentSessionId,
    }));
  }

  async revoke(userId: string, sessionId: string, now = new Date()) {
    const result = await this.database.db.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now },
    });
    if (result.count !== 1) {
      throw new NotFoundException({
        code: "SESSION_NOT_FOUND",
        message: "Session not found.",
      });
    }
  }
}
