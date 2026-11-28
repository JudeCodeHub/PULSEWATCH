import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabaseClient } from "@pulsewatch/database";
import { applyEndpointResult } from "../dist/incident-opening.js";

const databaseUrl = process.env.PW_INCIDENT_DATABASE_URL;

test(
  "real transactions serialize incident opening and roll back partial transitions",
  { skip: databaseUrl ? false : "PW_INCIDENT_DATABASE_URL is not set" },
  async () => {
    const database = createDatabaseClient(databaseUrl);
    const workspaceId = randomUUID();
    const userId = randomUUID();
    const monitorId = randomUUID();
    const base = new Date("2026-01-01T00:00:00.000Z");
    const incidentIds = [];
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
          data: { id: workspaceId, name: "Incident concurrency test" },
        });
        await transaction.membership.create({
          data: { workspaceId, userId, role: "OWNER" },
        });
      });
      await database.monitor.create({
        data: {
          id: monitorId,
          workspaceId,
          name: "Concurrent target",
          url: "https://example.com/health",
          intervalSeconds: 60,
          failureThreshold: 3,
          recoveryThreshold: 2,
          state: {
            create: {
              health: "SUSPECTED_FAILURE",
              lastObservedHealth: "SUSPECTED_FAILURE",
              lastScheduledAt: new Date(base.getTime() + 120_000),
              lastResultAt: new Date(base.getTime() + 121_000),
              failureStreak: 2,
            },
          },
        },
      });

      for (const minute of [1, 2]) {
        const scheduledAt = new Date(base.getTime() + minute * 60_000);
        const completedAt = new Date(scheduledAt.getTime() + 1_000);
        const run = await database.checkRun.create({
          data: {
            workspaceId,
            monitorId,
            generation: 1,
            scheduledAt,
            state: "COMPLETED",
            completedAt,
          },
        });
        await database.checkResult.create({
          data: {
            runId: run.id,
            workspaceId,
            monitorId,
            scheduledAt,
            startedAt: scheduledAt,
            completedAt,
            outcome: "FAILURE",
            failureCategory: "ENDPOINT",
            region: "integration",
            safeErrorCode: "TARGET_TIMEOUT",
          },
        });
      }

      const commitFailure = (minute) =>
        database.$transaction(async (transaction) => {
          const scheduledAt = new Date(base.getTime() + minute * 60_000);
          const completedAt = new Date(scheduledAt.getTime() + 1_000);
          const run = await transaction.checkRun.create({
            data: {
              workspaceId,
              monitorId,
              generation: 1,
              scheduledAt,
              state: "COMPLETED",
              completedAt,
            },
          });
          await transaction.checkResult.create({
            data: {
              runId: run.id,
              workspaceId,
              monitorId,
              scheduledAt,
              startedAt: scheduledAt,
              completedAt,
              outcome: "FAILURE",
              failureCategory: "ENDPOINT",
              region: "integration",
              safeErrorCode: "TARGET_TIMEOUT",
            },
          });
          return applyEndpointResult(
            transaction,
            { workspaceId, monitorId, generation: 1, scheduledAt },
            {
              outcome: "FAILURE",
              failureCategory: "ENDPOINT",
              completedAt,
            },
          );
        });

      await Promise.all([commitFailure(3), commitFailure(4)]);
      const incidents = await database.incident.findMany({
        where: { monitorId },
      });
      incidentIds.push(...incidents.map(({ id }) => id));
      assert.equal(incidents.length, 1);
      assert.equal(
        await database.incidentEvent.count({
          where: { incidentId: incidents[0].id, type: "OPENED" },
        }),
        1,
      );
      assert.equal(
        await database.outboxEvent.count({
          where: {
            kind: "incident.notification.opened",
            aggregateId: incidents[0].id,
          },
        }),
        1,
      );

      const beforeRollback = await database.checkResult.count({
        where: { monitorId },
      });
      await assert.rejects(
        database.$transaction(async (transaction) => {
          await transaction.incidentEvent.create({
            data: {
              incidentId: incidents[0].id,
              type: "UPDATE",
              visibility: "PRIVATE",
              text: "must roll back",
              sequence: 99,
            },
          });
          throw new Error("ROLLBACK_PROBE");
        }),
        /ROLLBACK_PROBE/u,
      );
      assert.equal(
        await database.incidentEvent.count({
          where: { incidentId: incidents[0].id, sequence: 99 },
        }),
        0,
      );
      assert.equal(
        await database.checkResult.count({ where: { monitorId } }),
        beforeRollback,
      );
    } finally {
      await database.monitorState
        .updateMany({
          where: { monitorId },
          data: { activeIncidentId: null },
        })
        .catch(() => undefined);
      if (incidentIds.length) {
        await database.outboxEvent
          .deleteMany({ where: { aggregateId: { in: incidentIds } } })
          .catch(() => undefined);
        await database.incident
          .deleteMany({ where: { id: { in: incidentIds } } })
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
