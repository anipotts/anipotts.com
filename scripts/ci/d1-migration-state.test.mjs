import assert from "node:assert/strict";
import test from "node:test";
import { migrationState } from "./d1-migration-state.mjs";

const record = (number) => ({
  file: `000${number}_x.sql`,
  schema_fingerprint_before: `before-${number}`,
  schema_fingerprint_after: `after-${number}`,
});
const bootstrap = { automatic_remote_apply: true };
const manifest = { bootstrap, migrations: [record(2), record(1)] };

test("the first unapplied migration names the schema production must have", () => {
  assert.deepEqual(migrationState(manifest, []), {
    pending: true,
    schema: "before-1",
    schemaAfter: "after-2",
    files: ["0001_x.sql", "0002_x.sql"],
  });
  assert.deepEqual(migrationState(manifest, ["0001_x.sql"]), {
    pending: true,
    schema: "before-2",
    schemaAfter: "after-2",
    files: ["0002_x.sql"],
  });
});

test("a release that rolled back leaves nothing to apply again", () => {
  assert.deepEqual(migrationState(manifest, ["0001_x.sql", "0002_x.sql"]), {
    pending: false,
    schema: "after-2",
  });
});

test("a release never applies an approval migration itself", () => {
  const drop = { ...record(3), risk: "approval", applied: "2026-12-28" };
  const held = { bootstrap, migrations: [...manifest.migrations, drop] };
  const before = ["0001_x.sql", "0002_x.sql"];
  assert.throws(() => migrationState(held, before), /applied by hand/);
  assert.throws(() => migrationState(held, []), /applied by hand/);
  assert.deepEqual(migrationState(held, [...before, "0003_x.sql"]), {
    pending: false,
    schema: "after-3",
  });
});

test("a gap in the ledger stops the release", () => {
  assert.throws(() => migrationState(manifest, ["0002_x.sql"]), /skipped/);
});

test("the manifest can hold migrations, but only while one is pending", () => {
  const off = { ...manifest, bootstrap: { automatic_remote_apply: false } };
  assert.throws(
    () => migrationState(off, ["0001_x.sql"]),
    /0002_x.sql is held/,
  );
  assert.equal(
    migrationState(off, ["0001_x.sql", "0002_x.sql"]).pending,
    false,
  );
});
