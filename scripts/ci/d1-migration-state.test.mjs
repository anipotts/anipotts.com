import assert from "node:assert/strict";
import test from "node:test";
import { migrationState } from "./d1-migration-state.mjs";

const record = (number) => ({
  file: `000${number}_x.sql`,
  schema_fingerprint_before: `before-${number}`,
  schema_fingerprint_after: `after-${number}`,
});
const manifest = { migrations: [record(2), record(1)] };

test("the first unapplied migration names the schema production must have", () => {
  assert.deepEqual(migrationState(manifest, []), {
    pending: true,
    schema: "before-1",
  });
  assert.deepEqual(migrationState(manifest, ["0001_x.sql"]), {
    pending: true,
    schema: "before-2",
  });
});

test("a release that rolled back leaves nothing to apply again", () => {
  assert.deepEqual(migrationState(manifest, ["0001_x.sql", "0002_x.sql"]), {
    pending: false,
    schema: "after-2",
  });
});

test("a gap in the ledger stops the release", () => {
  assert.throws(() => migrationState(manifest, ["0002_x.sql"]), /skipped/);
});
