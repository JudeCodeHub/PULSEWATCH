import assert from "node:assert/strict";
import test from "node:test";
import { OutboundLimitError } from "../dist/monitors/bounded-request.js";
import { DnsPolicyError } from "../dist/monitors/dns-policy.js";
import {
  LocalInfrastructureError,
  runClassifiedProbe,
  WorkerExecutionError,
} from "../dist/monitors/probe-outcome.js";

const input = {
  url: "https://api.example.com/",
  method: "GET",
  timeoutMs: 5_000,
  acceptedStatusRanges: [{ from: 200, to: 299 }],
  maxLatencyMs: 500,
};

test("status and latency assertions are endpoint failures", async () => {
  const status = await runClassifiedProbe(input, async () => ({
    statusCode: 503,
    durationMs: 20,
  }));
  const latency = await runClassifiedProbe(input, async () => ({
    statusCode: 204,
    durationMs: 501,
  }));
  assert.deepEqual(
    [status.outcome, status.failureCategory, status.safeErrorCode],
    ["FAILURE", "ENDPOINT", "STATUS_ASSERTION_FAILED"],
  );
  assert.equal(latency.safeErrorCode, "LATENCY_ASSERTION_FAILED");
});

test("target timeout and ordinary DNS errors are endpoint outcomes", async () => {
  for (const error of [
    new OutboundLimitError("DEADLINE_EXCEEDED"),
    new DnsPolicyError("DNS_NO_ANSWERS"),
  ]) {
    const result = await runClassifiedProbe(input, async () => {
      throw error;
    });
    assert.equal(result.outcome, "FAILURE");
    assert.equal(result.failureCategory, "ENDPOINT");
  }
});

test("blocked targets cannot be mistaken for endpoint downtime", async () => {
  const result = await runClassifiedProbe(input, async () => {
    throw new DnsPolicyError("DNS_NONPUBLIC_ANSWER");
  });
  assert.deepEqual(
    [result.outcome, result.failureCategory, result.safeErrorCode],
    ["SYSTEM_ERROR", "BLOCKED_TARGET", "TARGET_BLOCKED"],
  );
});

test("worker and local infrastructure failures remain distinct", async () => {
  const worker = await runClassifiedProbe(input, async () => {
    throw new WorkerExecutionError();
  });
  const infrastructure = await runClassifiedProbe(input, async () => {
    throw new LocalInfrastructureError("QUEUE_UNAVAILABLE");
  });
  assert.deepEqual(
    [worker.outcome, worker.failureCategory],
    ["SYSTEM_ERROR", "WORKER"],
  );
  assert.deepEqual(
    [infrastructure.outcome, infrastructure.failureCategory],
    ["SYSTEM_ERROR", "LOCAL_INFRASTRUCTURE"],
  );
});
