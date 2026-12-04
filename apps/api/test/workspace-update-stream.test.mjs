import assert from "node:assert/strict";
import test from "node:test";
import {
  hasLiveWorkspaceAccess,
  parseWorkspaceUpdateHint,
} from "../dist/workspace-updates/workspace-update-stream.service.js";

test("workspace update hints accept only minimal versioned tenant payloads", () => {
  assert.deepEqual(
    parseWorkspaceUpdateHint(
      JSON.stringify({
        version: 1,
        workspaceId: "workspace-1",
        resource: "monitors",
        resourceId: "monitor-1",
      }),
    ),
    {
      version: 1,
      workspaceId: "workspace-1",
      resource: "monitors",
      resourceId: "monitor-1",
    },
  );
  assert.equal(
    parseWorkspaceUpdateHint(
      JSON.stringify({
        version: 1,
        workspaceId: "workspace-1",
        resource: "secrets",
      }),
    ),
    null,
  );
  assert.equal(parseWorkspaceUpdateHint("not-json"), null);
});

test("live stream access requires an active shared session and membership", async () => {
  let query;
  const active = await hasLiveWorkspaceAccess(
    {
      session: {
        async findFirst(input) {
          query = input;
          return { id: "session-1" };
        },
      },
    },
    "workspace-1",
    "session-1",
    "user-1",
    new Date("2026-12-04T00:00:00.000Z"),
  );
  assert.equal(active, true);
  assert.equal(query.where.id, "session-1");
  assert.equal(query.where.userId, "user-1");
  assert.equal(query.where.user.memberships.some.workspaceId, "workspace-1");

  assert.equal(
    await hasLiveWorkspaceAccess(
      {
        session: {
          async findFirst() {
            return null;
          },
        },
      },
      "workspace-1",
      "session-1",
      "user-1",
    ),
    false,
  );
});
