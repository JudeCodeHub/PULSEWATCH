import { isIP } from "node:net";

const IPV4_BLOCKS: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 8],
  [0x0a000000, 8],
  [0x64400000, 10],
  [0x7f000000, 8],
  [0xa9fe0000, 16],
  [0xac100000, 12],
  [0xc0000000, 24],
  [0xc0000200, 24],
  [0xc0586300, 24],
  [0xc0a80000, 16],
  [0xc6120000, 15],
  [0xc6336400, 24],
  [0xcb007100, 24],
  [0xe0000000, 4],
  [0xf0000000, 4],
];

function ipv4Number(address: string): number {
  return address
    .split(".")
    .reduce((value, octet) => value * 256 + Number(octet), 0);
}

function ipv4Matches(value: number, network: number, prefix: number): boolean {
  const divisor = 2 ** (32 - prefix);
  return Math.floor(value / divisor) === Math.floor(network / divisor);
}

function ipv6Number(address: string): bigint {
  let normalized = address;
  const dottedTail = normalized.match(/(?:^|:)(\d+\.\d+\.\d+\.\d+)$/u)?.[1];
  if (dottedTail) {
    const ipv4 = ipv4Number(dottedTail);
    normalized = normalized.replace(
      dottedTail,
      `${(ipv4 >>> 16).toString(16)}:${(ipv4 & 0xffff).toString(16)}`,
    );
  }
  const [left = "", right = ""] = normalized.split("::", 2);
  const leftParts = left ? left.split(":") : [];
  const rightParts = right ? right.split(":") : [];
  const omitted = 8 - leftParts.length - rightParts.length;
  const parts = [
    ...leftParts,
    ...Array.from({ length: omitted }, () => "0"),
    ...rightParts,
  ];
  return parts.reduce(
    (value, part) => (value << 16n) | BigInt(`0x${part || "0"}`),
    0n,
  );
}

function ipv6Matches(value: bigint, network: bigint, prefix: number): boolean {
  const shift = BigInt(128 - prefix);
  return value >> shift === network >> shift;
}

export function isPublicIpAddress(input: string): boolean {
  const address =
    input.startsWith("[") && input.endsWith("]") ? input.slice(1, -1) : input;
  const version = isIP(address);
  if (version === 4) {
    const value = ipv4Number(address);
    return !IPV4_BLOCKS.some(([network, prefix]) =>
      ipv4Matches(value, network, prefix),
    );
  }
  if (version !== 6) return false;

  const value = ipv6Number(address.toLowerCase());
  if (ipv6Matches(value, 0x00000000000000000000ffff00000000n, 96)) {
    return isPublicIpAddress(
      [24, 16, 8, 0]
        .map((shift) => Number((value >> BigInt(shift)) & 0xffn))
        .join("."),
    );
  }

  // Current globally routable unicast space is 2000::/3. This conservative
  // allowlist excludes unspecified, loopback, ULA, link-local and multicast.
  if (!ipv6Matches(value, 0x20000000000000000000000000000000n, 3)) {
    return false;
  }
  const blocked: ReadonlyArray<readonly [bigint, number]> = [
    [0x20010000000000000000000000000000n, 23],
    [0x20010db8000000000000000000000000n, 32],
    [0x20020000000000000000000000000000n, 16],
    [0x3fff0000000000000000000000000000n, 20],
  ];
  return !blocked.some(([network, prefix]) =>
    ipv6Matches(value, network, prefix),
  );
}

export function isIpLiteral(hostname: string): boolean {
  const address =
    hostname.startsWith("[") && hostname.endsWith("]")
      ? hostname.slice(1, -1)
      : hostname;
  return isIP(address) !== 0;
}

export function ipAddressKey(input: string): string | null {
  const address =
    input.startsWith("[") && input.endsWith("]") ? input.slice(1, -1) : input;
  const version = isIP(address);
  if (version === 4) return `4:${ipv4Number(address)}`;
  if (version !== 6) return null;
  const value = ipv6Number(address.toLowerCase());
  if (ipv6Matches(value, 0x00000000000000000000ffff00000000n, 96)) {
    return `4:${Number(value & 0xffffffffn)}`;
  }
  return `6:${value.toString(16)}`;
}
