import assert from "node:assert/strict";
import test from "node:test";
import {
  DnsPolicyError,
  resolvePublicTargetAddresses,
} from "../dist/monitors/dns-policy.js";

function resolver(ipv4, ipv6) {
  return {
    resolve4: async () => ipv4,
    resolve6: async () => ipv6,
  };
}

test("DNS policy validates and returns every A and AAAA answer", async () => {
  const addresses = await resolvePublicTargetAddresses(
    "api.example.com",
    resolver(["8.8.8.8", "1.1.1.1"], ["2001:4860:4860::8888"]),
  );
  assert.deepEqual(addresses, ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"]);
});

test("one nonpublic answer blocks an otherwise public DNS response", async () => {
  await assert.rejects(
    resolvePublicTargetAddresses(
      "mixed.example.com",
      resolver(["8.8.8.8", "169.254.169.254"], ["2001:4860:4860::8888"]),
    ),
    (error) =>
      error instanceof DnsPolicyError && error.code === "DNS_NONPUBLIC_ANSWER",
  );
});

test("DNS policy fails closed for missing answers and resolver failures", async () => {
  await assert.rejects(
    resolvePublicTargetAddresses("empty.example.com", resolver([], [])),
    (error) => error.code === "DNS_NO_ANSWERS",
  );
  await assert.rejects(
    resolvePublicTargetAddresses("failed.example.com", {
      resolve4: async () => {
        throw Object.assign(new Error("failure"), { code: "ESERVFAIL" });
      },
      resolve6: async () => ["2001:4860:4860::8888"],
    }),
    (error) => error.code === "DNS_LOOKUP_FAILED",
  );
});

test("literal targets are validated without an alternate DNS path", async () => {
  assert.deepEqual(await resolvePublicTargetAddresses("8.8.8.8"), ["8.8.8.8"]);
  await assert.rejects(
    resolvePublicTargetAddresses("[::ffff:127.0.0.1]"),
    (error) => error.code === "DNS_NONPUBLIC_ANSWER",
  );
});
