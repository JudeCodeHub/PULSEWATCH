import assert from "node:assert/strict";
import test from "node:test";

import {
  createTenantFixture,
  createTwoTenantFixtures,
} from "../testing/factories.mjs";

function collectIds(value, ids = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, ids);
    return ids;
  }

  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if ((key === "id" || key.endsWith("Id")) && typeof item === "string") {
        ids.add(item);
      } else {
        collectIds(item, ids);
      }
    }
  }

  return ids;
}

test("factory output is deterministic", () => {
  assert.deepEqual(createTenantFixture(7), createTenantFixture(7));
});

test("two tenant fixtures have internally consistent and disjoint ownership", () => {
  const [first, second] = createTwoTenantFixtures();

  assert.ok(first);
  assert.ok(second);
  assert.equal(first.membership.workspaceId, first.workspace.id);
  assert.equal(first.membership.userId, first.user.id);
  assert.equal(first.monitor.workspaceId, first.workspace.id);
  assert.equal(first.monitorState.monitorId, first.monitor.id);
  assert.equal(second.membership.workspaceId, second.workspace.id);
  assert.equal(second.membership.userId, second.user.id);
  assert.equal(second.monitor.workspaceId, second.workspace.id);
  assert.equal(second.monitorState.monitorId, second.monitor.id);

  const firstIds = collectIds(first);
  const secondIds = collectIds(second);
  assert.equal(
    [...firstIds].some((id) => secondIds.has(id)),
    false,
  );
});

test("fixtures use reserved domains and contain no raw credentials", () => {
  const serialized = JSON.stringify(createTwoTenantFixtures());

  assert.match(serialized, /\.invalid/);
  assert.doesNotMatch(serialized, /authorization|cookie|rawToken|databaseUrl/i);
  assert.doesNotMatch(serialized, /postgresql:\/\/|redis:\/\//i);
  assert.match(serialized, /test-only-not-a-real-password-hash/);
});

test("factory rejects invalid tenant numbers", () => {
  assert.throws(() => createTenantFixture(0), /tenantNumber/);
  assert.throws(() => createTenantFixture(1.5), /tenantNumber/);
});
