import assert from "node:assert/strict";
import test from "node:test";
import {
  maintenanceCoversInstant,
  unionMaintenanceIntervals,
} from "../dist/maintenance.js";

const at = (minute) =>
  new Date(`2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`);

test("overlapping and touching windows form one effective monitor period", () => {
  const effective = unionMaintenanceIntervals([
    {
      windowId: "second",
      monitorId: "monitor-a",
      startsAt: at(10),
      endsAt: at(30),
    },
    {
      windowId: "first",
      monitorId: "monitor-a",
      startsAt: at(0),
      endsAt: at(15),
    },
    {
      windowId: "touching",
      monitorId: "monitor-a",
      startsAt: at(30),
      endsAt: at(40),
    },
  ]);
  assert.deepEqual(effective, [
    {
      monitorId: "monitor-a",
      startsAt: at(0),
      endsAt: at(40),
      windowIds: ["first", "second", "touching"],
    },
  ]);
});

test("different monitors and separated periods remain independent", () => {
  const effective = unionMaintenanceIntervals([
    {
      windowId: "a-1",
      monitorId: "monitor-a",
      startsAt: at(0),
      endsAt: at(10),
    },
    {
      windowId: "a-2",
      monitorId: "monitor-a",
      startsAt: at(20),
      endsAt: at(30),
    },
    {
      windowId: "b-1",
      monitorId: "monitor-b",
      startsAt: at(5),
      endsAt: at(25),
    },
  ]);
  assert.equal(effective.length, 3);
  assert.deepEqual(
    effective.map(({ monitorId, windowIds }) => [monitorId, windowIds]),
    [
      ["monitor-a", ["a-1"]],
      ["monitor-a", ["a-2"]],
      ["monitor-b", ["b-1"]],
    ],
  );
});

test("cancelled windows do not extend effective maintenance", () => {
  const effective = unionMaintenanceIntervals([
    {
      windowId: "active",
      monitorId: "monitor-a",
      startsAt: at(0),
      endsAt: at(10),
    },
    {
      windowId: "cancelled",
      monitorId: "monitor-a",
      startsAt: at(5),
      endsAt: at(30),
      cancelledAt: at(0),
    },
  ]);
  assert.equal(effective[0].endsAt.getTime(), at(10).getTime());
});

test("coverage uses half-open boundaries", () => {
  const effective = unionMaintenanceIntervals([
    {
      windowId: "window",
      monitorId: "monitor-a",
      startsAt: at(10),
      endsAt: at(20),
    },
  ]);
  assert.equal(maintenanceCoversInstant(effective, "monitor-a", at(10)), true);
  assert.equal(maintenanceCoversInstant(effective, "monitor-a", at(20)), false);
});
