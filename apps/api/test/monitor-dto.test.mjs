import assert from "node:assert/strict";
import test from "node:test";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CreateMonitorDto } from "../dist/monitors/monitor.dto.js";

test("monitor configuration accepts PRD limits and applies defaults", async () => {
  const monitor = plainToInstance(CreateMonitorDto, {
    name: " API health ",
    url: "https://api.example.com/health",
    intervalSeconds: 60,
  });
  assert.deepEqual(await validate(monitor), []);
  assert.equal(monitor.name, "API health");
  assert.equal(monitor.timeoutMs, 10_000);
  assert.equal(monitor.assertions.acceptedStatusRanges[0].from, 200);
  assert.equal(monitor.assertions.acceptedStatusRanges[0].to, 299);
});

test("monitor configuration rejects unsafe URLs and out-of-range values", async () => {
  const monitor = plainToInstance(CreateMonitorDto, {
    name: "",
    url: "https://user:secret@example.com:8443/health#fragment",
    method: "POST",
    intervalSeconds: 30,
    timeoutMs: 16_000,
    assertions: { acceptedStatusRanges: [{ from: 500, to: 400 }] },
    maxLatencyMs: 0,
    failureThreshold: 1,
    recoveryThreshold: 4,
    tags: ["api", 42],
  });
  const properties = new Set(
    (await validate(monitor)).map(({ property }) => property),
  );
  for (const property of [
    "name",
    "url",
    "method",
    "intervalSeconds",
    "timeoutMs",
    "assertions",
    "maxLatencyMs",
    "failureThreshold",
    "recoveryThreshold",
    "tags",
  ]) {
    assert.equal(properties.has(property), true, property);
  }
});
