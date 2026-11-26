import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptMonitorHeaders,
  encryptMonitorHeaders,
  loadMonitorSecretKeyring,
  MonitorSecretDecryptionError,
} from "../dist/monitors/monitor-secret.js";

const encodedKey = Buffer.alloc(32, 7).toString("base64");
const keyring = { activeVersion: 2, keys: { 1: encodedKey, 2: encodedKey } };

test("monitor headers use randomized versioned authenticated encryption", () => {
  const headers = { authorization: "Bearer secret", "x-api-key": "private" };
  const first = encryptMonitorHeaders(headers, "workspace:monitor", keyring);
  const second = encryptMonitorHeaders(headers, "workspace:monitor", keyring);
  assert.equal(first.keyVersion, 2);
  assert.notDeepEqual(first.ciphertext, second.ciphertext);
  assert.doesNotMatch(first.ciphertext.toString("utf8"), /Bearer secret/);
  assert.deepEqual(
    decryptMonitorHeaders(first.ciphertext, 2, "workspace:monitor", keyring),
    headers,
  );
});

test("tampering, wrong context, and unknown versions fail closed", () => {
  const encrypted = encryptMonitorHeaders(
    { authorization: "Bearer secret" },
    "workspace:monitor",
    keyring,
  );
  const tampered = Buffer.from(encrypted.ciphertext);
  tampered[tampered.length - 1] ^= 1;
  for (const operation of [
    () => decryptMonitorHeaders(tampered, 2, "workspace:monitor", keyring),
    () =>
      decryptMonitorHeaders(encrypted.ciphertext, 2, "other:monitor", keyring),
    () =>
      decryptMonitorHeaders(
        encrypted.ciphertext,
        99,
        "workspace:monitor",
        keyring,
      ),
  ]) {
    assert.throws(operation, MonitorSecretDecryptionError);
  }
});

test("keyring loads active version and keys from server environment", () => {
  assert.deepEqual(
    loadMonitorSecretKeyring({
      MONITOR_SECRET_ACTIVE_VERSION: "2",
      MONITOR_SECRET_KEYS: JSON.stringify({ 1: encodedKey, 2: encodedKey }),
    }),
    keyring,
  );
});
