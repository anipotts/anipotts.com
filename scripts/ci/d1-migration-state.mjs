#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseD1SchemaResult } from "./d1-schema-fingerprint.mjs";
import { loadManifest } from "./migration-policy.mjs";

/** Production's own ledger decides what a release applies. Say which files are
 * left, which schema production must have now, and which it must have after. */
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
  if (manifest.bootstrap.automatic_remote_apply !== true)
    throw new Error(
      `${records[next].file} is held: automatic_remote_apply is off`,
    );
  return {
    pending: true,
    schema: records[next].schema_fingerprint_before,
    schemaAfter: records.at(-1).schema_fingerprint_after,
    files: records.slice(next).map((record) => record.file),
  };
}

/** The files named in a saved `SELECT name FROM d1_migrations` result. */
export function appliedFiles(path) {
  return parseD1SchemaResult(JSON.parse(readFileSync(path, "utf8"))).map(
    (row) => row.name,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const state = migrationState(loadManifest(), appliedFiles(process.argv[2]));
    console.log(`pending=${state.pending}`);
    console.log(`schema=${state.schema}`);
    console.log(`schema_after=${state.schemaAfter ?? state.schema}`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
