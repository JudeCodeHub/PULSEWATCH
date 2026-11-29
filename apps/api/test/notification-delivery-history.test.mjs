import assert from "node:assert/strict";
import test from "node:test";
import { NotificationDeliveryHistoryService } from "../dist/alerts/notification-delivery-history.service.js";

test("delivery history is tenant scoped and exposes only safe attempt fields", async () => {
  const workspaceId = "22222222-2222-4222-8222-222222222222";
  let query;
  const item = {
    id: "delivery-id",
    status: "SUCCEEDED",
    attemptCount: 1,
    terminalReason: null,
    attempts: [
      {
        id: "attempt-id",
        outcome: "SUCCEEDED",
        safeResponseCode: "HTTP_204",
        providerReference: "provider-reference",
      },
    ],
  };
  const service = new NotificationDeliveryHistoryService({
    db: {
      notificationDelivery: {
        findMany: async (input) => {
          query = input;
          return [item];
        },
      },
    },
  });
  assert.deepEqual(await service.list(workspaceId), { items: [item] });
  assert.deepEqual(query.where, { workspaceId });
  assert.equal(query.take, 100);
  assert.equal(query.select.destination.select.encryptedConfig, undefined);
  assert.equal(query.select.attempts.select.safeResponseCode, true);
  assert.equal(query.select.attempts.select.providerReference, true);
});
