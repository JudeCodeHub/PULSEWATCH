import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Queue } from "bullmq";
import { createDatabaseClient } from "@pulsewatch/database";
import {
  bullMqConnectionFromUrl,
  checkRunJobId,
  createBullMqRunDelivery,
  createProbeQueue,
  PROBE_JOB_NAME,
  PROBE_QUEUE_NAME,
} from "../dist/bullmq-dispatch.js";
import { planDueRuns } from "../dist/due-monitor-claimer.js";
import { dispatchNextRunEvent } from "../dist/outbox-dispatcher.js";

const integration = process.env.PULSEWATCH_INTEGRATION === "1";

test(
  "real PostgreSQL and Redis preserve scheduler and dispatch recovery invariants",
  { skip: !integration, timeout: 30_000 },
  async () => {
    const databaseUrl = process.env.DATABASE_URL;
    const redisUrl = process.env.REDIS_URL;
    assert.ok(databaseUrl);
    assert.ok(redisUrl);
    const database = createDatabaseClient(databaseUrl);
    const workspaceId = randomUUID();
    const userId = randomUUID();
    const monitorId = randomUUID();
    const rollbackMonitorId = randomUUID();
    const createdOutboxIds = [];
    let queue;
    let recoveryQueue;
    let outageQueue;

    await database.$connect();
    try {
      await database.$transaction(async (transaction) => {
        await transaction.user.create({
          data: {
            id: userId,
            normalizedEmail: `${userId}@integration.pulsewatch.invalid`,
            passwordHash: "integration-test-only",
            verifiedAt: new Date(),
          },
        });
        await transaction.workspace.create({
          data: { id: workspaceId, name: "Scheduler integration" },
        });
        await transaction.membership.create({
          data: { workspaceId, userId, role: "OWNER" },
        });
      });
      const dueAt = new Date(Date.now() - 1_000);
      await database.monitor.create({
        data: {
          id: monitorId,
          workspaceId,
          name: "Race target",
          url: "https://example.com/health",
          intervalSeconds: 60,
          nextDueAt: dueAt,
          state: { create: {} },
        },
      });

      await Promise.all([planDueRuns(database), planDueRuns(database)]);
      const runs = await database.checkRun.findMany({ where: { monitorId } });
      assert.equal(runs.length, 1, "dual schedulers planned one run");
      const event = await database.outboxEvent.findFirstOrThrow({
        where: { kind: "check-run.dispatch", aggregateId: runs[0].id },
      });
      createdOutboxIds.push(event.id);

      const rollbackDueAt = new Date(Date.now() - 180_000);
      await database.monitor.create({
        data: {
          id: rollbackMonitorId,
          workspaceId,
          name: "Rollback target",
          url: "https://example.com/rollback",
          intervalSeconds: 60,
          nextDueAt: rollbackDueAt,
        },
      });
      await assert.rejects(planDueRuns(database));
      assert.equal(
        await database.checkRun.count({
          where: { monitorId: rollbackMonitorId },
        }),
        0,
      );
      assert.equal(
        (
          await database.monitor.findUniqueOrThrow({
            where: { id: rollbackMonitorId },
          })
        ).nextDueAt?.getTime(),
        rollbackDueAt.getTime(),
      );

      queue = createProbeQueue(redisUrl);
      const delivery = createBullMqRunDelivery(queue);
      await delivery({
        id: event.id,
        aggregateId: event.aggregateId,
        payload: event.payload,
        attemptCount: event.attemptCount,
      });
      await queue.close();
      queue = undefined;

      outageQueue = new Queue(PROBE_QUEUE_NAME, {
        connection: {
          ...bullMqConnectionFromUrl(redisUrl),
          port: 1,
          connectTimeout: 250,
          enableOfflineQueue: false,
          retryStrategy: () => null,
        },
      });
      outageQueue.on("error", () => {});
      await dispatchNextRunEvent(
        database,
        createBullMqRunDelivery(outageQueue),
      );
      const retained = await database.outboxEvent.findUniqueOrThrow({
        where: { id: event.id },
      });
      assert.equal(retained.dispatchedAt, null);
      assert.equal(retained.attemptCount, 1);
      await database.outboxEvent.update({
        where: { id: event.id },
        data: { retryAt: new Date(0) },
      });

      recoveryQueue = createProbeQueue(redisUrl);
      await dispatchNextRunEvent(
        database,
        createBullMqRunDelivery(recoveryQueue),
      );
      const recovered = await database.outboxEvent.findUniqueOrThrow({
        where: { id: event.id },
      });
      assert.ok(recovered.dispatchedAt, "restart acknowledged existing job");
      const job = await recoveryQueue.getJob(checkRunJobId(runs[0].id));
      assert.ok(job);
      assert.equal(job.name, PROBE_JOB_NAME);
      await job.remove();
    } finally {
      await outageQueue?.close().catch(() => undefined);
      await queue?.close().catch(() => undefined);
      await recoveryQueue?.close().catch(() => undefined);
      if (createdOutboxIds.length) {
        await database.outboxEvent
          .deleteMany({ where: { id: { in: createdOutboxIds } } })
          .catch(() => undefined);
      }
      await database.workspace
        .deleteMany({ where: { id: workspaceId } })
        .catch(() => undefined);
      await database.user
        .deleteMany({ where: { id: userId } })
        .catch(() => undefined);
      await database.$disconnect();
    }
  },
);
