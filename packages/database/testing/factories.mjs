const FIXED_TIME = "2026-01-01T00:00:00.000Z";
const TEST_ONLY_PASSWORD_HASH = "test-only-not-a-real-password-hash";

function deterministicUuid(tenantNumber, entityNumber) {
  const tenant = tenantNumber.toString(16).padStart(8, "0");
  const entity = entityNumber.toString(16).padStart(4, "0");
  const tail = (tenantNumber * 1000 + entityNumber)
    .toString(16)
    .padStart(12, "0");

  return `${tenant}-${entity}-4000-8000-${tail}`;
}

function assertTenantNumber(tenantNumber) {
  if (
    !Number.isSafeInteger(tenantNumber) ||
    tenantNumber < 1 ||
    tenantNumber > 999_999
  ) {
    throw new TypeError(
      "tenantNumber must be an integer from 1 through 999999",
    );
  }
}

export function createTenantFixture(tenantNumber) {
  assertTenantNumber(tenantNumber);

  const userId = deterministicUuid(tenantNumber, 1);
  const workspaceId = deterministicUuid(tenantNumber, 2);
  const monitorId = deterministicUuid(tenantNumber, 3);

  return {
    user: {
      id: userId,
      normalizedEmail: `owner-${tenantNumber}@fixtures.pulsewatch.invalid`,
      passwordHash: TEST_ONLY_PASSWORD_HASH,
      verifiedAt: FIXED_TIME,
      createdAt: FIXED_TIME,
    },
    workspace: {
      id: workspaceId,
      name: `Fixture workspace ${tenantNumber}`,
      timezone: "UTC",
      createdAt: FIXED_TIME,
    },
    membership: {
      workspaceId,
      userId,
      role: "OWNER",
      createdAt: FIXED_TIME,
    },
    monitor: {
      id: monitorId,
      workspaceId,
      name: `Fixture API ${tenantNumber}`,
      url: `https://tenant-${tenantNumber}.fixtures.pulsewatch.invalid/health`,
      method: "GET",
      intervalSeconds: 60,
      timeoutMs: 10_000,
      assertions: {
        acceptedStatusRanges: [{ from: 200, to: 299 }],
      },
      failureThreshold: 3,
      recoveryThreshold: 2,
      tags: ["fixture"],
      generation: 1,
      enabled: true,
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
    },
    monitorState: {
      monitorId,
      health: "PENDING",
      failureStreak: 0,
      recoveryStreak: 0,
      version: 1,
    },
  };
}

export function createTwoTenantFixtures() {
  return [createTenantFixture(1), createTenantFixture(2)];
}
