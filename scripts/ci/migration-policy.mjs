#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The published-content database is the only D1 a release migrates.
export const MIGRATION_DIR = "apps/admin/migrations/content-publication";
const MANIFEST_PATH = `${MIGRATION_DIR}/manifest.json`;

export function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function sqlWithoutComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

export function classifySql(sql) {
  const body = sqlWithoutComments(sql);
  const unsafe = [
    /\bDROP\b/i,
    /\bDELETE\s+FROM\b/i,
    /\bTRUNCATE\b/i,
    /\bUPDATE\b/i,
    /\bREPLACE\s+INTO\b/i,
    /\bALTER\s+TABLE\b(?![\s\S]*\bADD\s+COLUMN\b)/i,
    /\bCREATE\s+TRIGGER\b/i,
    /\bPRAGMA\b/i,
  ];
  if (unsafe.some((pattern) => pattern.test(body))) return "approval";

  const statements = body
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  if (statements.length === 0) return "unknown";
  const safe = statements.every((statement) =>
    /^(?:CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS|CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS|ALTER\s+TABLE\s+\S+\s+ADD\s+COLUMN|INSERT\s+OR\s+IGNORE\s+INTO)\b/i.test(
      statement,
    ),
  );
  return safe ? "automatic" : "unknown";
}

export function loadManifest(readFile = readFileSync) {
  return JSON.parse(readFile(MANIFEST_PATH, "utf8"));
}

export function verifyManifest(options = {}) {
  const readFile = options.readFile || readFileSync;
  const manifest = options.manifest || loadManifest(readFile);
  const listed = new Map(manifest.historical);
  const future = new Set(manifest.migrations.map((record) => record.file));
  const actualFiles = (options.files || readdirSync(MIGRATION_DIR))
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort();

  if (listed.size + future.size !== actualFiles.length) {
    throw new Error(
      "historical migration inventory does not match the manifest",
    );
  }
  for (const file of actualFiles) {
    if (future.has(file)) continue;
    const expected = listed.get(file);
    if (!expected)
      throw new Error(`historical migration is unrecorded: ${file}`);
    const actual = sha256(readFile(join(MIGRATION_DIR, file)));
    if (actual !== expected) {
      throw new Error(`recorded migration was edited: ${file}`);
    }
  }
  for (const record of manifest.migrations)
    validateRecord(
      record,
      readFile(join(MIGRATION_DIR, record.file), "utf8"),
      record.file,
      manifest.bootstrap,
    );
  return manifest;
}

function validateRecord(record, sql, file, bootstrap) {
  for (const field of [
    "checksum",
    "risk",
    "consumers",
    "preconditions",
    "postconditions",
    "rollback",
    "schema_fingerprint_before",
    "schema_fingerprint_after",
  ]) {
    if (!record?.[field] || record[field].length === 0) {
      throw new Error(`${file} is missing migration metadata: ${field}`);
    }
  }
  if (record.checksum !== `sha256:${sha256(sql)}`) {
    throw new Error(`${file} checksum does not match its manifest record`);
  }
  if (
    bootstrap.status === "verified" &&
    [
      record.schema_fingerprint_before,
      record.schema_fingerprint_after,
    ].includes("pending_bootstrap")
  ) {
    throw new Error(
      `${file} must pin schema fingerprints after bootstrap verification`,
    );
  }
  for (const field of [
    "schema_fingerprint_before",
    "schema_fingerprint_after",
  ]) {
    const value = record[field];
    const pendingBootstrap =
      bootstrap.status !== "verified" && value === "pending_bootstrap";
    if (!pendingBootstrap && !/^sha256:[0-9a-f]{64}$/.test(value)) {
      throw new Error(`${file} has an invalid ${field}`);
    }
  }
  const observed = classifySql(sql);
  if (record.risk === "automatic" && observed !== "automatic") {
    throw new Error(`${file} is not provably safe for automatic migration`);
  }
  if (!["automatic", "approval"].includes(record.risk)) {
    throw new Error(`${file} has an unknown migration risk`);
  }
  if (
    record.applied !== undefined &&
    (record.risk !== "approval" || !/^\d{4}-\d{2}-\d{2}$/.test(record.applied))
  ) {
    throw new Error(`${file} has an invalid applied date`);
  }
  for (const phase of ["preconditions", "postconditions"]) {
    for (const condition of record[phase]) {
      if (
        typeof condition?.sql !== "string" ||
        !/^SELECT\b/i.test(condition.sql.trim()) ||
        !condition.expected ||
        typeof condition.expected !== "object" ||
        Array.isArray(condition.expected)
      ) {
        throw new Error(`${file} has an unsafe ${phase} record`);
      }
    }
  }
  return record;
}

/** An approval record is applied by hand first, then dated in the manifest.
 * The release still checks production's ledger before it trusts the date. */
const releasable = (record) =>
  record.risk === "automatic" || Boolean(record.applied);

/** The schema version a release's builds report: the newest migration that is
 * applied, or that this release applies. A held record stops the count, and
 * holds every record after it. */
export function releaseSchemaVersion(manifest) {
  const autoApplies =
    manifest.bootstrap.status === "verified" &&
    manifest.bootstrap.automatic_remote_apply === true;
  const records = [...manifest.migrations].sort((a, b) =>
    a.file.localeCompare(b.file),
  );
  const held = records.findIndex(
    (record) => !autoApplies || !releasable(record),
  );
  return [
    manifest.bootstrap.baseline_through,
    ...manifest.historical.map(([file]) => file),
    ...(held === -1 ? records : records.slice(0, held)).map(({ file }) => file),
  ]
    .sort()
    .at(-1)
    .slice(0, 4);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const manifest = verifyManifest();
    console.log(`bootstrap_status=${manifest.bootstrap.status}`);
    console.log(
      `automatic_remote_apply=${String(manifest.bootstrap.automatic_remote_apply)}`,
    );
    console.log(`schema_version=${releaseSchemaVersion(manifest)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
