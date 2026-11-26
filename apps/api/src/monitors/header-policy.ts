import { registerDecorator, type ValidationOptions } from "class-validator";

export const MAX_OUTBOUND_HEADERS = 20;
export const MAX_OUTBOUND_HEADER_BYTES = 8 * 1024;

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const PROHIBITED = new Set([
  "connection",
  "content-length",
  "cookie",
  "forwarded",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
]);

export class HeaderPolicyError extends Error {
  constructor(readonly code: string) {
    super("Custom headers violate the outbound header policy.");
    this.name = "HeaderPolicyError";
  }
}

function hasUnsafeValueCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return (code < 32 && code !== 9) || code === 127;
  });
}

export function normalizeOutboundHeaders(
  value: unknown,
): Readonly<Record<string, string>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HeaderPolicyError("INVALID_HEADER_OBJECT");
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_OUTBOUND_HEADERS) {
    throw new HeaderPolicyError("TOO_MANY_HEADERS");
  }

  const normalized: Record<string, string> = {};
  let totalBytes = 0;
  for (const [name, rawValue] of entries) {
    const lowerName = name.toLowerCase();
    if (
      !HEADER_NAME.test(name) ||
      PROHIBITED.has(lowerName) ||
      lowerName.startsWith("x-forwarded-") ||
      lowerName in normalized
    ) {
      throw new HeaderPolicyError("PROHIBITED_HEADER");
    }
    if (typeof rawValue !== "string" || hasUnsafeValueCharacter(rawValue)) {
      throw new HeaderPolicyError("INVALID_HEADER_VALUE");
    }
    totalBytes += Buffer.byteLength(name) + Buffer.byteLength(rawValue) + 4;
    if (totalBytes > MAX_OUTBOUND_HEADER_BYTES) {
      throw new HeaderPolicyError("HEADERS_TOO_LARGE");
    }
    normalized[lowerName] = rawValue;
  }
  return Object.freeze(normalized);
}

export function IsOutboundHeaderSet(options?: ValidationOptions) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: "isOutboundHeaderSet",
      target: target.constructor,
      propertyName,
      ...(options ? { options } : {}),
      validator: {
        validate(value: unknown): boolean {
          try {
            normalizeOutboundHeaders(value);
            return true;
          } catch {
            return false;
          }
        },
        defaultMessage(): string {
          return "headers contain prohibited, unsafe, or oversized values";
        },
      },
    });
  };
}
