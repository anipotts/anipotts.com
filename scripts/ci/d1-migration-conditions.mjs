#!/usr/bin/env node

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appliedFiles, migrationState } from "./d1-migration-state.mjs";
import { loadManifest } from "./migration-policy.mjs";

/** Only files production has not applied yet. A condition that held before an
 * older migration ran is false afterwards. */
export function selectedConditions(manifest, files, phase) {
  return manifest.migrations
    .filter((record) => files.includes(record.file))
    .flatMap((record) =>
      record[phase].map((condition) => ({ file: record.file, ...condition })),
    );
}

export function assertConditionResult(condition, payload) {
  const batches = Array.isArray(payload) ? payload : [payload];
  for (const batch of batches) {
    if (batch.success !== true)
      throw new Error(`${condition.file} condition failed`);
    if (
      batch.meta?.changed_db === true ||
      (batch.meta?.changes ?? batch.meta?.rows_written ?? 0) !== 0
    ) {
      throw new Error(`${condition.file} condition unexpectedly wrote rows`);
    }
  }
  const row = batches.flatMap((batch) => batch.results || [])[0];
  assert.ok(row, `${condition.file} condition returned no row`);
  for (const [key, expected] of Object.entries(condition.expected)) {
    assert.deepEqual(row[key], expected, `${condition.file} expected ${key}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [phase, ledger] = process.argv.slice(2);
  if (!["preconditions", "postconditions"].includes(phase) || !ledger) {
    console.error(
      "usage: d1-migration-conditions.mjs <preconditions|postconditions> <ledger-json>",
    );
    process.exit(2);
  }
  const manifest = loadManifest();
  // The ledger was saved before the release applied anything.
  const { files = [] } = migrationState(manifest, appliedFiles(ledger));
  const conditions = selectedConditions(manifest, files, phase);
  for (const condition of conditions) {
    const output = execFileSync(
      "pnpm",
      [
        "exec",
        "wrangler",
        "d1",
        "execute",
        manifest.owner.database_name,
        "--remote",
        "--config",
        manifest.owner.wrangler_config,
        "--json",
        "--command",
        condition.sql,
      ],
      { encoding: "utf8", env: process.env },
    );
    assertConditionResult(condition, JSON.parse(output));
    console.log(`${condition.file} ${phase} passed with rows_written=0`);
  }
}
