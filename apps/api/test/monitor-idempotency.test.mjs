import assert from "node:assert/strict";
import test from "node:test";
import { plainToInstance } from "class-transformer";
import { CreateMonitorDto } from "../dist/monitors/monitor.dto.js";
import { MonitorService } from "../dist/monitors/monitor.service.js";

function idempotentService() {
  const records = new Map();
  let monitorCreates = 0;
  let chain = Promise.resolve();
  const transaction = {
    $executeRaw: async () => undefined,
    idempotencyRecord: {
      findUnique: async ({ where }) => {
        const scope = where.actorId_workspaceId_route_key;
        return records.get(Object.values(scope).join("|")) ?? null;
      },
      create: async ({ data }) => {
        records.set(
          [data.actorId, data.workspaceId, data.route, data.key].join("|"),
          { id: "record-id", ...data },
        );
      },
      delete: async ({ where }) => {
        for (const [scope, record] of records) {
          if (record.id === where.id) records.delete(scope);
        }
      },
    },
    membership: { findFirst: async () => ({ userId: "member-id" }) },
    monitor: {
      count: async () => 0,
      create: async ({ data }) => ({
        ...data,
        id: `monitor-${++monitorCreates}`,
        createdAt: new Date("2026-11-27T00:00:00.000Z"),
      }),
    },
    monitorState: { create: async () => undefined },
    monitorConfigurationInterval: { create: async () => undefined },
    auditLog: { create: async () => ({ id: "audit-id" }) },
  };
  const db = {
    $transaction: (work) => {
      const result = chain.then(() => work(transaction));
      chain = result.catch(() => undefined);
      return result;
    },
  };
  return {
    service: new MonitorService({ db }),
    getMonitorCreates: () => monitorCreates,
  };
}

const monitorInput = () =>
  plainToInstance(CreateMonitorDto, {
    name: "API health",
    url: "https://api.example.com/health",
    intervalSeconds: 60,
  });

test("concurrent duplicate creation replays one persisted result", async () => {
  const { service, getMonitorCreates } = idempotentService();
  const now = new Date("2026-11-27T00:00:00.000Z");
  const create = () =>
    service.create(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      monitorInput(),
      "request-id",
      now,
      "retry-key",
    );

  const [first, replay] = await Promise.all([create(), create()]);

  assert.equal(getMonitorCreates(), 1);
  assert.equal(first.id, replay.id);
});

test("reusing a scoped key with a different payload fails", async () => {
  const { service } = idempotentService();
  const now = new Date("2026-11-27T00:00:00.000Z");
  await service.create(
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    monitorInput(),
    "request-id",
    now,
    "retry-key",
  );
  const changed = monitorInput();
  changed.name = "Different monitor";

  await assert.rejects(
    service.create(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      changed,
      "request-id",
      now,
      "retry-key",
    ),
    (error) => error.getResponse().code === "IDEMPOTENCY_KEY_REUSED",
  );
});
