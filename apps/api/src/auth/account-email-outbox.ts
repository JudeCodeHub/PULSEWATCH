import { createConnection } from "node:net";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { DatabaseClient } from "@pulsewatch/database";

const EVENT_KINDS = [
  "account.verify-email",
  "account.reset-password",
  "destination.verify-email",
];
const MAX_RETRY_DELAY_MS = 60 * 60 * 1_000;

interface VerificationEmailPayload {
  to: string;
  tokenCiphertext: string;
  tokenIv: string;
  tokenTag: string;
  expiresAt: string;
}

export interface AccountEmail {
  to: string;
  subject: string;
  text: string;
}

export type AccountEmailSender = (email: AccountEmail) => Promise<void>;

function verificationPayload(value: unknown): VerificationEmailPayload {
  if (
    typeof value !== "object" ||
    value === null ||
    !("to" in value) ||
    !("tokenCiphertext" in value) ||
    !("tokenIv" in value) ||
    !("tokenTag" in value) ||
    !("expiresAt" in value) ||
    typeof value.to !== "string" ||
    typeof value.tokenCiphertext !== "string" ||
    typeof value.tokenIv !== "string" ||
    typeof value.tokenTag !== "string" ||
    typeof value.expiresAt !== "string"
  ) {
    throw new Error("INVALID_ACCOUNT_EMAIL_PAYLOAD");
  }
  return value as VerificationEmailPayload;
}

function encryptionKey(encodedKey: string): Buffer {
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) throw new Error("INVALID_ACCOUNT_EMAIL_KEY");
  return key;
}

export function encryptAccountEmailToken(token: string, encodedKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(encodedKey), iv);
  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  return {
    tokenCiphertext: ciphertext.toString("base64url"),
    tokenIv: iv.toString("base64url"),
    tokenTag: cipher.getAuthTag().toString("base64url"),
  };
}

function decryptAccountEmailToken(
  payload: VerificationEmailPayload,
  encodedKey: string,
): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(encodedKey),
    Buffer.from(payload.tokenIv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(payload.tokenTag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(payload.tokenCiphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function retryDelay(attemptCount: number): number {
  return Math.min(2 ** Math.min(attemptCount, 10) * 1_000, MAX_RETRY_DELAY_MS);
}

export async function dispatchNextAccountEmail(
  database: DatabaseClient,
  send: AccountEmailSender,
  webOrigin: string,
  encodedKey: string,
  now = new Date(),
): Promise<boolean> {
  const event = await database.outboxEvent.findFirst({
    where: {
      kind: { in: EVENT_KINDS },
      dispatchedAt: null,
      retryAt: { lte: now },
    },
    orderBy: [{ retryAt: "asc" }, { createdAt: "asc" }],
  });
  if (!event) return false;

  try {
    const payload = verificationPayload(event.payload);
    const token = decryptAccountEmailToken(payload, encodedKey);
    const isReset = event.kind === "account.reset-password";
    const isDestination = event.kind === "destination.verify-email";
    const actionUrl = new URL(
      isReset
        ? "/reset-password"
        : isDestination
          ? "/verify-destination"
          : "/verify-email",
      webOrigin,
    );
    actionUrl.searchParams.set("token", token);
    await send({
      to: payload.to,
      subject: isReset
        ? "Reset your PulseWatch password"
        : isDestination
          ? "Verify your PulseWatch alert destination"
          : "Verify your PulseWatch account",
      text: `${isReset ? "Reset your PulseWatch password" : isDestination ? "Verify your PulseWatch alert destination" : "Verify your PulseWatch account"}: ${actionUrl.toString()}\n\nThis link expires at ${payload.expiresAt}.`,
    });
    await database.outboxEvent.updateMany({
      where: { id: event.id, dispatchedAt: null },
      data: { dispatchedAt: new Date(), lastErrorCode: null },
    });
  } catch {
    const attemptCount = event.attemptCount + 1;
    await database.outboxEvent.updateMany({
      where: { id: event.id, dispatchedAt: null },
      data: {
        attemptCount,
        lastErrorCode: "EMAIL_DELIVERY_FAILED",
        retryAt: new Date(now.getTime() + retryDelay(attemptCount)),
      },
    });
  }
  return true;
}

function sanitizeHeader(value: string): string {
  if (/[\r\n]/.test(value)) throw new Error("INVALID_EMAIL_HEADER");
  return value;
}

export function createLocalSmtpSender(options: {
  host: string;
  port: number;
  from: string;
}): AccountEmailSender {
  return async (email) => {
    const socket = createConnection(options.port, options.host);
    socket.setEncoding("utf8");
    const responses: string[] = [];
    let socketError: Error | undefined;
    socket.on("data", (chunk: string) => responses.push(chunk));
    socket.on("error", (error) => {
      socketError = error;
    });
    const wait = async (code: number) => {
      for (let index = 0; index < 100; index += 1) {
        if (socketError) throw socketError;
        if (
          responses
            .join("")
            .split("\n")
            .some((line) => line.startsWith(`${code} `))
        )
          return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error("SMTP_RESPONSE_TIMEOUT");
    };
    const command = async (value: string, code: number) => {
      responses.length = 0;
      socket.write(`${value}\r\n`);
      await wait(code);
    };
    try {
      await wait(220);
      await command("EHLO pulsewatch.local", 250);
      await command(`MAIL FROM:<${sanitizeHeader(options.from)}>`, 250);
      await command(`RCPT TO:<${sanitizeHeader(email.to)}>`, 250);
      await command("DATA", 354);
      const body = email.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
      await command(
        `From: ${sanitizeHeader(options.from)}\r\nTo: ${sanitizeHeader(email.to)}\r\nSubject: ${sanitizeHeader(email.subject)}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n.`,
        250,
      );
      await command("QUIT", 221);
    } finally {
      socket.destroy();
    }
  };
}
