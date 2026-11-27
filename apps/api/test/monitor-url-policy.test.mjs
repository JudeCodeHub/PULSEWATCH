import assert from "node:assert/strict";
import test from "node:test";
import { canonicalizeMonitorTarget } from "../dist/monitors/monitor-validation.js";

test("canonical target policy normalizes allowed HTTP and HTTPS URLs", () => {
  assert.equal(
    canonicalizeMonitorTarget("HTTPS://API.Example.COM:443/health?q=ok"),
    "https://api.example.com/health?q=ok",
  );
  assert.equal(
    canonicalizeMonitorTarget("http://example.com:80"),
    "http://example.com/",
  );
  assert.equal(
    canonicalizeMonitorTarget("https://example.com:80/health"),
    "https://example.com:80/health",
  );
});

test("canonical target policy rejects unsafe and ambiguous authority syntax", () => {
  for (const target of [
    "ftp://example.com/file",
    "https://user:secret@example.com/",
    "https://@example.com/",
    "https://example.com:8443/",
    "https://example.com/#fragment",
    "https://example.com./",
    "https://example..com/",
    "https://-example.com/",
    "https://example.com\\@internal.test/",
    " https://example.com/",
    "https://example.com/\ninternal",
  ]) {
    assert.throws(() => canonicalizeMonitorTarget(target), target);
  }
});
