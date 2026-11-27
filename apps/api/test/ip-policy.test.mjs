import assert from "node:assert/strict";
import test from "node:test";
import { isPublicIpAddress } from "../dist/monitors/ip-policy.js";
import { canonicalizeMonitorTarget } from "../dist/monitors/monitor-validation.js";

test("public IP policy accepts globally routable IPv4 and IPv6", () => {
  for (const address of ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"])
    assert.equal(isPublicIpAddress(address), true, address);
});

test("public IP policy blocks nonpublic, metadata and mapped addresses", () => {
  for (const address of [
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "240.0.0.1",
    "::",
    "::1",
    "fc00::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
  ])
    assert.equal(isPublicIpAddress(address), false, address);
});

test("URL parsing cannot bypass classification with encoded IPv4 literals", () => {
  for (const target of [
    "http://2130706433/",
    "http://0177.0.0.1/",
    "http://0x7f000001/",
    "http://127.1/",
    "http://0xA9FEA9FE/",
    "http://[::ffff:7f00:1]/",
  ])
    assert.throws(() => canonicalizeMonitorTarget(target), target);
});
