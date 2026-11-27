import { resolve4, resolve6 } from "node:dns/promises";
import { isIpLiteral, isPublicIpAddress } from "./ip-policy.js";

export type DnsPolicyErrorCode =
  "DNS_LOOKUP_FAILED" | "DNS_NO_ANSWERS" | "DNS_NONPUBLIC_ANSWER";

export class DnsPolicyError extends Error {
  constructor(readonly code: DnsPolicyErrorCode) {
    super("Target DNS resolution violates the outbound request policy.");
    this.name = "DnsPolicyError";
  }
}

export interface TargetResolver {
  resolve4(hostname: string): Promise<string[]>;
  resolve6(hostname: string): Promise<string[]>;
}

const systemResolver: TargetResolver = { resolve4, resolve6 };
const EMPTY_ANSWER_CODES = new Set(["ENODATA", "ENOTFOUND"]);

function answersOrThrow(
  result: PromiseSettledResult<string[]>,
): readonly string[] {
  if (result.status === "fulfilled") return result.value;
  const code = (result.reason as { code?: unknown } | undefined)?.code;
  if (typeof code === "string" && EMPTY_ANSWER_CODES.has(code)) return [];
  throw new DnsPolicyError("DNS_LOOKUP_FAILED");
}

export async function resolvePublicTargetAddresses(
  hostname: string,
  resolver: TargetResolver = systemResolver,
): Promise<readonly string[]> {
  const literal =
    hostname.startsWith("[") && hostname.endsWith("]")
      ? hostname.slice(1, -1)
      : hostname;
  if (isIpLiteral(hostname)) {
    if (!isPublicIpAddress(literal)) {
      throw new DnsPolicyError("DNS_NONPUBLIC_ANSWER");
    }
    return [literal];
  }

  const [ipv4Result, ipv6Result] = await Promise.allSettled([
    resolver.resolve4(hostname),
    resolver.resolve6(hostname),
  ]);
  const addresses = [
    ...answersOrThrow(ipv4Result),
    ...answersOrThrow(ipv6Result),
  ];
  if (addresses.length === 0) {
    throw new DnsPolicyError("DNS_NO_ANSWERS");
  }
  if (addresses.some((address) => !isPublicIpAddress(address))) {
    throw new DnsPolicyError("DNS_NONPUBLIC_ANSWER");
  }
  return [...new Set(addresses)];
}
