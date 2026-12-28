#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseD1SchemaResult } from "./d1-schema-fingerprint.mjs";
import { loadManifest } from "./migration-policy.mjs";

/** Migrations stay applied when a release rolls back, so the next release can
 * find them already in Wrangler's ledger. Say whether any are left to apply
 * and which schema production must have now. */
export function migrationState(manifest, applied) {
  const records = [...manifest.migrations].sort((a, b) =>
    a.file.localeCompare(b.file),
  );
  if (records.length === 0) throw new Error("the manifest has no migrations");
  const next = records.findIndex((record) => !applied.includes(record.file));
  if (next === -1)
    return {
      pending: false,
      schema: records.at(-1).schema_fingerprint_after,
    };
  if (records.slice(next).some((record) => applied.includes(record.file)))
    throw new Error(`${records[next].file} was skipped in production`);
  const held = records.slice(next).find((record) => record.risk === "approval");
  if (held)
    throw new Error(`${held.file} must be applied by hand before a release`);
  return { pending: true, schema: records[next].schema_fingerprint_before };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const rows = parseD1SchemaResult(
      JSON.parse(readFileSync(process.argv[2], "utf8")),
    );
    const state = migrationState(
      loadManifest(),
      rows.map((row) => row.name),
    );
    console.log(`pending=${state.pending}`);
    console.log(`schema=${state.schema}`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
