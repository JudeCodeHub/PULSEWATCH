import { cpus } from "node:os";
import process from "node:process";

import { argon2id, hash } from "argon2";

const candidates = [
  { memoryCost: 19_456, timeCost: 2, parallelism: 1 },
  { memoryCost: 32_768, timeCost: 3, parallelism: 1 },
  { memoryCost: 65_536, timeCost: 3, parallelism: 1 },
];
const password = "pulsewatch-benchmark-password-not-a-credential";

function percentile(values, percentileValue) {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((percentileValue / 100) * sorted.length) - 1,
  );
  return sorted[index];
}

async function measure(candidate) {
  await hash(password, { type: argon2id, ...candidate });
  const samples = [];

  for (let index = 0; index < 5; index += 1) {
    const startedAt = process.hrtime.bigint();
    await hash(password, { type: argon2id, ...candidate });
    samples.push(Number(process.hrtime.bigint() - startedAt) / 1_000_000);
  }

  return {
    ...candidate,
    medianMs: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
  };
}

const results = [];
for (const candidate of candidates) results.push(await measure(candidate));

console.log(`Node: ${process.version}`);
console.log(`CPU: ${cpus()[0]?.model ?? "unknown"}`);
console.log("Samples: 5 measured hashes after one warm-up per candidate");
console.table(
  results.map((result) => ({
    memoryKiB: result.memoryCost,
    timeCost: result.timeCost,
    parallelism: result.parallelism,
    medianMs: result.medianMs.toFixed(2),
    p95Ms: result.p95Ms.toFixed(2),
  })),
);
