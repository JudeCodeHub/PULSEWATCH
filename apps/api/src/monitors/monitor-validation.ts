import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from "class-validator";
import { isIpLiteral, isPublicIpAddress } from "./ip-policy.js";

export class MonitorUrlPolicyError extends Error {
  constructor() {
    super("Target URL violates the monitor URL policy.");
    this.name = "MonitorUrlPolicyError";
  }
}

function hasAmbiguousUrlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 32 || code === 127 || character === "\\";
  });
}

export function canonicalizeMonitorTarget(value: unknown): string {
  if (
    typeof value !== "string" ||
    hasAmbiguousUrlCharacter(value) ||
    value.includes("#")
  ) {
    throw new MonitorUrlPolicyError();
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MonitorUrlPolicyError();
  }

  const authority =
    value
      .slice(value.indexOf(":") + 1)
      .replace(/^\/\//u, "")
      .split(/[/?#]/u, 1)[0] ?? "";
  const hostname = url.hostname.toLowerCase();
  const bracketedIpv6 = hostname.startsWith("[") && hostname.endsWith("]");
  if (
    !["http:", "https:"].includes(url.protocol) ||
    authority.includes("@") ||
    url.username ||
    url.password ||
    !hostname ||
    hostname.includes("%") ||
    hostname.endsWith(".") ||
    hostname.includes("..") ||
    (isIpLiteral(hostname) && !isPublicIpAddress(hostname)) ||
    (!bracketedIpv6 &&
      hostname
        .split(".")
        .some(
          (label) =>
            label.length > 63 ||
            !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label),
        )) ||
    (url.port !== "" && url.port !== "80" && url.port !== "443")
  ) {
    throw new MonitorUrlPolicyError();
  }

  url.hostname = hostname;
  return url.toString();
}

export function IsMonitorUrl(options?: ValidationOptions) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: "isMonitorUrl",
      target: target.constructor,
      propertyName,
      ...(options ? { options } : {}),
      validator: {
        validate(value: unknown): boolean {
          try {
            canonicalizeMonitorTarget(value);
            return true;
          } catch {
            return false;
          }
        },
        defaultMessage(): string {
          return "url must be HTTP(S), use port 80 or 443, and contain no credentials or fragment";
        },
      },
    });
  };
}

export function IsOrderedStatusRange(options?: ValidationOptions) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: "isOrderedStatusRange",
      target: target.constructor,
      propertyName,
      ...(options ? { options } : {}),
      validator: {
        validate(value: unknown, arguments_: ValidationArguments): boolean {
          const from = (arguments_.object as { from?: unknown }).from;
          return (
            typeof from === "number" &&
            typeof value === "number" &&
            from <= value
          );
        },
        defaultMessage(): string {
          return "status range start must not exceed its end";
        },
      },
    });
  };
}
