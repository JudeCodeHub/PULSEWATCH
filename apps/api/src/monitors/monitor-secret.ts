import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readMonitorSecretEnvironment } from "@pulsewatch/config/server";

const FORMAT_VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface MonitorSecretKeyring {
  activeVersion: number;
  keys: Readonly<Record<string, string>>;
}

export interface EncryptedMonitorHeaders {
  ciphertext: Buffer;
  keyVersion: number;
}

export class MonitorSecretDecryptionError extends Error {
  constructor() {
    super("Monitor secret could not be decrypted.");
    this.name = "MonitorSecretDecryptionError";
  }
}

export function loadMonitorSecretKeyring(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MonitorSecretKeyring {
  return readMonitorSecretEnvironment(env);
}

function keyFor(keyring: MonitorSecretKeyring, version: number): Buffer {
  const encoded = keyring.keys[String(version)];
  if (!encoded) throw new MonitorSecretDecryptionError();
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new MonitorSecretDecryptionError();
  return key;
}

export function encryptMonitorHeaders(
  headers: Readonly<Record<string, string>>,
  context: string,
  keyring = loadMonitorSecretKeyring(),
): EncryptedMonitorHeaders {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(
    "aes-256-gcm",
    keyFor(keyring, keyring.activeVersion),
    iv,
  );
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(headers), "utf8"),
    cipher.final(),
  ]);
  return {
    ciphertext: Buffer.concat([
      Buffer.from([FORMAT_VERSION]),
      iv,
      cipher.getAuthTag(),
      encrypted,
    ]),
    keyVersion: keyring.activeVersion,
  };
}

export function decryptMonitorHeaders(
  ciphertext: Uint8Array,
  keyVersion: number,
  context: string,
  keyring = loadMonitorSecretKeyring(),
): Readonly<Record<string, string>> {
  try {
    const envelope = Buffer.from(ciphertext);
    if (
      envelope[0] !== FORMAT_VERSION ||
      envelope.length < 1 + IV_BYTES + TAG_BYTES
    ) {
      throw new Error();
    }
    const ivStart = 1;
    const tagStart = ivStart + IV_BYTES;
    const bodyStart = tagStart + TAG_BYTES;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFor(keyring, keyVersion),
      envelope.subarray(ivStart, tagStart),
    );
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(envelope.subarray(tagStart, bodyStart));
    const plaintext = Buffer.concat([
      decipher.update(envelope.subarray(bodyStart)),
      decipher.final(),
    ]).toString("utf8");
    const parsed: unknown = JSON.parse(plaintext);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    return Object.freeze(parsed as Record<string, string>);
  } catch {
    throw new MonitorSecretDecryptionError();
  }
}
