import assert from "node:assert/strict";
import test from "node:test";
import { parseWorkspaceUpdateHint } from "../dist/workspace-updates/workspace-update-stream.service.js";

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
