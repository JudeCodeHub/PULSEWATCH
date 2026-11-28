import assert from "node:assert/strict";
import test from "node:test";
import { IncidentService } from "../dist/incidents/incident.service.js";

const workspaceId = "22222222-2222-4222-8222-222222222222";
const incidentId = "44444444-4444-4444-8444-444444444444";
const actorId = "77777777-7777-4777-8777-777777777777";
const now = new Date("2026-01-01T00:00:00.000Z");

function database(lockedIncident) {
  const writes = { incident: null, event: null };
  const transaction = {
    $queryRaw: async () => (lockedIncident ? [lockedIncident] : []),
    incident: {
      update: async (input) => void (writes.incident = input),
    },
    incidentEvent: {
      findFirst: async () => ({ sequence: 3 }),
      create: async (input) => {
        writes.event = input;
        return input.data;
      },
    },
  };
  return {
    service: new IncidentService({
      db: { $transaction: async (work) => work(transaction) },
    }),
    writes,
  };
}

test("acknowledgment records ownership without changing recovery", async () => {
  const { service, writes } = database({
    id: incidentId,
    acknowledgedAt: null,
    acknowledgedById: null,
  });
  const result = await service.acknowledge(
    workspaceId,
    incidentId,
    actorId,
    now,
  );
  assert.deepEqual(writes.incident.data, {
    acknowledgedAt: now,
    acknowledgedById: actorId,
  });
  assert.equal("resolvedAt" in writes.incident.data, false);
  assert.equal(writes.event.data.type, "ACKNOWLEDGED");
  assert.equal(writes.event.data.visibility, "PRIVATE");
  assert.equal(writes.event.data.sequence, 4);
  assert.equal(result.alreadyAcknowledged, false);
});

test("repeated acknowledgment is idempotent", async () => {
  const { service, writes } = database({
    id: incidentId,
    acknowledgedAt: now,
    acknowledgedById: actorId,
  });
  const result = await service.acknowledge(
    workspaceId,
    incidentId,
    actorId,
    now,
  );
  assert.equal(result.alreadyAcknowledged, true);
  assert.equal(writes.incident, null);
  assert.equal(writes.event, null);
});

test("private updates normalize unsafe control characters", async () => {
  const { service, writes } = database({ id: incidentId });
  await service.addPrivateUpdate(
    workspaceId,
    incidentId,
    actorId,
    "  investigating\u0000\r\nupstream  ",
    now,
  );
  assert.equal(writes.event.data.type, "UPDATE");
  assert.equal(writes.event.data.visibility, "PRIVATE");
  assert.equal(writes.event.data.text, "investigating\nupstream");
  assert.equal(writes.event.data.actorId, actorId);
});

test("empty sanitized updates are rejected before a transaction", async () => {
  let transactions = 0;
  const service = new IncidentService({
    db: { $transaction: async () => void (transactions += 1) },
  });
  await assert.rejects(
    service.addPrivateUpdate(workspaceId, incidentId, actorId, "\u0000  ", now),
    (error) => error.getStatus() === 400,
  );
  assert.equal(transactions, 0);
});
