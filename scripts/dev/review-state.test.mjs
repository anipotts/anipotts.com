import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isAlive,
  ownsProcess,
  processCommand,
  syncHealth,
  nodeSupported,
} from "./review-state.mjs";
test("sync freshness depends on checked time, not publication age", () => {
  const now = Date.now();
  assert.equal(
    syncHealth(
      {
        version: 12,
        syncedAt: "2020-01-01",
        checkedAt: new Date(now - 1000).toISOString(),
      },
      now,
    ).state,
    "current",
  );
  assert.equal(
    syncHealth({ checkedAt: new Date(now - 31000).toISOString() }, now).state,
    "stale",
  );
  assert.equal(
    syncHealth(
      {
        checkedAt: new Date(now).toISOString(),
        error: "authorization unavailable",
      },
      now,
    ).state,
    "error",
  );
  assert.equal(syncHealth(null, now).state, "unavailable");
});
test("runtime gate matches supported engines", () => {
  for (const v of ["24.19.0", "24.20.0", "25.0.0"])
    assert.equal(nodeSupported(v), true);
  for (const v of ["22.0.0", "24.18.9", "26.0.0"])
    assert.equal(nodeSupported(v), false);
});

test("preview records must match a live process, checkout and command", () => {
  const checkout = process.cwd();
  const record = { checkout, pid: process.pid };
  const command = processCommand(record.pid);
  assert.ok(command.length > 0);
  assert.equal(ownsProcess(record, checkout, command), true);
  assert.equal(ownsProcess(record, "/other", command), false);
  assert.equal(ownsProcess(record, checkout, "not-a-preview-worker"), false);
  assert.equal(ownsProcess(null, checkout, command), false);
  for (const pid of [undefined, "123", -1, 0, 1, 1.5]) {
    assert.equal(isAlive(pid), false);
    assert.equal(processCommand(pid), "");
  }
});
