import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import {
  assertConditionResult,
  selectedConditions,
} from "./d1-migration-conditions.mjs";
import {
  parseD1SchemaResult,
  schemaFingerprint,
} from "./d1-schema-fingerprint.mjs";
import {
  classifySql,
  loadManifest,
  MIGRATION_DIR,
  releaseSchemaVersion,
  sha256,
  verifyManifest,
} from "./migration-policy.mjs";

const print = (digit) => `sha256:${digit.repeat(64)}`;
const SQL = "CREATE TABLE IF NOT EXISTS canary (id TEXT PRIMARY KEY);";
const record = (file, change = {}) => ({
  file,
  checksum: `sha256:${sha256(SQL)}`,
  risk: "automatic",
  consumers: ["admin", "www"],
  preconditions: [{ sql: "SELECT 1 AS ok", expected: { ok: 1 } }],
  postconditions: [{ sql: "SELECT 1 AS ok", expected: { ok: 1 } }],
  rollback: "drop before the consumer deploys",
  schema_fingerprint_before: print("1"),
  schema_fingerprint_after: print("2"),
  ...change,
});
const manifest = (migrations, bootstrap = {}, historical = []) => ({
  bootstrap: {
    status: "verified",
    automatic_remote_apply: true,
    baseline_through: "0043_base.sql",
    ...bootstrap,
  },
  historical,
  migrations,
});
const verify = (value, { sql = SQL, files } = {}) =>
  verifyManifest({
    manifest: value,
    files: files ?? [
      ...value.migrations.map(({ file }) => file),
      ...value.historical.map(([file]) => file),
    ],
    readFile: () => sql,
  });

test("only additive SQL can apply on its own", () => {
  for (const [sql, risk] of [
    [SQL, "automatic"],
    ["CREATE INDEX IF NOT EXISTS i ON canary(id);", "automatic"],
    ["DELETE FROM canary;", "approval"],
    ["UPDATE canary SET id = 'x';", "approval"],
    ["DROP TABLE canary;", "approval"],
    ["VACUUM;", "unknown"],
  ])
    assert.equal(classifySql(sql), risk, sql);
  const drop = "DROP TABLE canary;";
  const change = { checksum: `sha256:${sha256(drop)}` };
  assert.throws(
    () => verify(manifest([record("0044_x.sql", change)]), { sql: drop }),
    /not provably safe/,
  );
  verify(manifest([record("0044_x.sql", { ...change, risk: "approval" })]), {
    sql: drop,
  });
});

test("every record is complete and matches its file", () => {
  verify(manifest([record("0044_x.sql")]));
  for (const [change, error] of [
    [{ checksum: print("0") }, /checksum does not match/],
    [{ schema_fingerprint_after: "nope" }, /invalid schema_fingerprint_after/],
    [{ schema_fingerprint_after: "pending_bootstrap" }, /must pin schema/],
    [{ postconditions: [] }, /missing migration metadata/],
    [
      { preconditions: [{ sql: "DELETE FROM x", expected: {} }] },
      /unsafe preconditions/,
    ],
    [{ applied: "2026-12-28" }, /invalid applied date/],
    [{ applied: "yes", risk: "approval" }, /invalid applied date/],
  ])
    assert.throws(
      () => verify(manifest([record("0044_x.sql", change)])),
      error,
    );
});

test("a migration cannot be added, removed or edited off the record", () => {
  const value = manifest([record("0044_x.sql")]);
  assert.throws(() => verify(value, { files: [] }), /does not match/);
  assert.throws(
    () => verify(value, { files: ["0044_x.sql", "0045_y.sql"] }),
    /does not match/,
  );
  assert.throws(
    () => verify(manifest([], {}, [["0001_x.sql", sha256("other")]])),
    /was edited/,
  );
});

test("the schema version is the newest migration a release can have", () => {
  const held = record("0045_x.sql", { risk: "approval" });
  const behind = record("0046_x.sql");
  const first = record("0044_x.sql");
  for (const [value, version] of [
    [manifest([]), "0043"],
    [manifest([first]), "0044"],
    [manifest([behind, first, held]), "0044"],
    [manifest([first, { ...held, applied: "2026-12-28" }]), "0045"],
    [manifest([first, behind], {}, [["0045_x.sql", ""]]), "0046"],
    [manifest([first], { automatic_remote_apply: false }), "0043"],
    [manifest([first], { status: "pending" }), "0043"],
  ])
    assert.equal(releaseSchemaVersion(value), version);

  const repository = verifyManifest();
  assert.deepEqual(repository, loadManifest());
  const files = readdirSync(MIGRATION_DIR).filter((f) => f.endsWith(".sql"));
  if (repository.migrations.every((r) => r.risk === "automatic" || r.applied))
    assert.equal(
      releaseSchemaVersion(repository),
      files.sort().at(-1).slice(0, 4),
    );
});

test("conditions run only for the files a release applies", () => {
  const value = manifest([record("0044_x.sql"), record("0045_x.sql")]);
  const pending = selectedConditions(value, ["0045_x.sql"], "preconditions");
  assert.deepEqual(
    pending.map(({ file }) => file),
    ["0045_x.sql"],
  );
  assert.deepEqual(selectedConditions(value, [], "postconditions"), []);
  const result = (row, meta = { rows_written: 0 }) => [
    { success: true, results: [row], meta },
  ];
  assertConditionResult(pending[0], result({ ok: 1 }));
  assert.throws(() => assertConditionResult(pending[0], result({ ok: 0 })));
  assert.throws(
    () => assertConditionResult(pending[0], result({ ok: 1 }, { changes: 1 })),
    /wrote rows/,
  );
});

test("a schema fingerprint ignores spacing and refuses a write", () => {
  const row = { type: "table", name: "canary", tbl_name: "canary" };
  assert.equal(
    schemaFingerprint([{ ...row, sql: "CREATE  TABLE canary (id)" }]),
    schemaFingerprint([{ ...row, sql: "CREATE TABLE canary (id)" }]),
  );
  assert.throws(
    () =>
      parseD1SchemaResult([
        { success: true, results: [row], meta: { rows_written: 1 } },
      ]),
    /unexpectedly wrote rows/,
  );
});
