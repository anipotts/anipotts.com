#!/usr/bin/env node

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  parseD1SchemaResult,
  schemaFingerprint,
} from "./d1-schema-fingerprint.mjs";
import { loadManifest, MIGRATION_DIR } from "./migration-policy.mjs";

/** Replay the real content migrations through Wrangler into an empty local
 * database: they apply in order, a second run does nothing, and the result is
 * the schema that the manifest pins. */
const root = mkdtempSync(join(tmpdir(), "anipotts-d1-proof-"));
const config = join(root, "wrangler.toml");
const database = "migration-proof";

function d1(...args) {
  return execFileSync(
    join(process.cwd(), "node_modules/.bin/wrangler"),
    [
      "d1",
      ...args,
      "--local",
      "--config",
      config,
      "--persist-to",
      join(root, "state"),
    ],
    { encoding: "utf8" },
  );
}

try {
  writeFileSync(join(root, "worker.mjs"), "export default { fetch() {} };\n");
  writeFileSync(
    config,
    [
      'name = "anipotts-migration-proof"',
      'main = "worker.mjs"',
      'compatibility_date = "2026-08-15"',
      "[[d1_databases]]",
      'binding = "CONTENT_DB"',
      `database_name = "${database}"`,
      'database_id = "00000000-0000-0000-0000-000000000000"',
      `migrations_dir = ${JSON.stringify(resolve(MIGRATION_DIR))}`,
      "",
    ].join("\n"),
  );

  const manifest = loadManifest();
  const files = [
    ...manifest.historical.map(([file]) => file),
    ...manifest.migrations.map(({ file }) => file),
  ].sort();
  const first = d1("migrations", "apply", database);
  for (const file of files) assert.ok(first.includes(file), file);
  assert.match(
    d1("migrations", "apply", database),
    /No migrations to apply/,
    "a second run must do nothing",
  );

  const query = (sql) =>
    parseD1SchemaResult(
      JSON.parse(d1("execute", database, "--json", "--command", sql)),
    );
  assert.deepEqual(
    query("SELECT name FROM d1_migrations ORDER BY name").map(
      ({ name }) => name,
    ),
    files,
  );
  const last = [...manifest.migrations]
    .sort((a, b) => a.file.localeCompare(b.file))
    .at(-1);
  assert.equal(
    schemaFingerprint(
      query(
        "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
      ),
    ),
    last?.schema_fingerprint_after ?? manifest.bootstrap.schema_fingerprint,
    "the replayed schema must match the manifest",
  );
  console.log(`local replay of ${files.length} content migrations passed`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
