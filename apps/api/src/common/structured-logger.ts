import type { LoggerService } from "@nestjs/common";

const REDACTED = "[REDACTED]";
const SENSITIVE_KEY =
  /authorization|cookie|token|secret|password|credential|api[-_]?key|encrypted/i;
const QUERY_KEY = /query|stringParams|searchParams/i;

export type LogSink = (line: string) => void;

function redactString(value: string): string {
  return value
    .replace(/\bBearer\s+[^\s,;]+/gi, `Bearer ${REDACTED}`)
    .replace(
      /\b(token|secret|password|session|cookie|authorization|api[-_]?key)=([^\s&;,]+)/gi,
      `$1=${REDACTED}`,
    )
    .replace(/([?&][^=\s&]+)=([^&\s]+)/g, `$1=${REDACTED}`)
    .replace(/\/\/[^/\s@]+@/g, `//${REDACTED}@`);
}

export function redactLogValue(
  value: unknown,
  key = "",
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === "undefined") return undefined;
  if (SENSITIVE_KEY.test(key) || QUERY_KEY.test(key)) return REDACTED;
  if (typeof value === "string") return redactString(value);
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactLogValue(item, "", seen));
  }

  return Object.fromEntries(
    Object.entries(value).map(([entryKey, entryValue]) => [
      entryKey,
      redactLogValue(entryValue, entryKey, seen),
    ]),
  );
}

export class StructuredLogger implements LoggerService {
  constructor(
    private readonly sink: LogSink = (line) =>
      process.stdout.write(`${line}\n`),
  ) {}

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write("info", message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.write("error", message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write("warn", message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write("debug", message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write("verbose", message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write("fatal", message, optionalParams);
  }

  private write(
    level: string,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    const possibleContext = optionalParams.at(-1);
    const hasContext = typeof possibleContext === "string";
    const metadata = hasContext ? optionalParams.slice(0, -1) : optionalParams;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message: redactLogValue(message),
      ...(hasContext ? { context: possibleContext } : {}),
      ...(metadata.length > 0
        ? {
            metadata: redactLogValue(
              metadata.length === 1 ? metadata[0] : metadata,
            ),
          }
        : {}),
    };

    this.sink(JSON.stringify(entry));
  }
}
