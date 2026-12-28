#!/usr/bin/env node
/** Local-only SQLite proof. Never connects to a provider or reads user content. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const migration = readFileSync(
  new URL(
    "../../apps/admin/migrations/content-publication/0001_published_snapshots.sql",
    import.meta.url,
  ),
  "utf8",
);
const contractMigration = readFileSync(
  new URL(
    "../../apps/admin/migrations/content-publication/0002_content_schema_version.sql",
    import.meta.url,
  ),
  "utf8",
);
const privateDraftMigration = readFileSync(
  new URL(
    "../../apps/admin/migrations/content-publication/0004_private_drafts.sql",
    import.meta.url,
  ),
  "utf8",
);
const draftBaseMigration = readFileSync(
  new URL(
    "../../apps/admin/migrations/content-publication/0005_draft_publication_base.sql",
    import.meta.url,
  ),
  "utf8",
);
const dropDraftCopiesMigration = readFileSync(
  new URL(
    "../../apps/admin/migrations/content-publication/0006_drop_draft_copies.sql",
    import.meta.url,
  ),
  "utf8",
);
const draftsDatabaseMigration = readFileSync(
  new URL(
    "../../apps/admin/migrations/drafts/0001_private_drafts.sql",
    import.meta.url,
  ),
  "utf8",
);
const repository = readFileSync(
  new URL(
    "../../packages/content/src/editorial/direct-publication.ts",
    import.meta.url,
  ),
  "utf8",
);
const schemaBlock = repository
  .split("export const DIRECT_PUBLICATION_SCHEMA_SQL = [")[1]
  .split("] as const;")[0];
const schema =
  [...schemaBlock.matchAll(/`([^`]+)`/g)].map((match) => match[1]).join(";\n") +
  ";";
const normalize = (value) =>
  value
    .replace(/^--.*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
assert.equal(
  normalize(migration),
  normalize(schema),
  "migration must match exported repository schema",
);
const contractBlock = repository
  .split("export const DIRECT_PUBLICATION_CONTRACT_MIGRATION_SQL = [")[1]
  .split("] as const;")[0];
assert.equal(
  normalize(contractMigration),
  normalize(
    [...contractBlock.matchAll(/`([^`]+)`/g)]
      .map((match) => match[1])
      .join(";\n") + ";",
  ),
  "additive migration must match repository contract schema",
);
// The private database started with the tables CONTENT_DB ended with, so the one
// move between them, on 2026-12-27, lost no column.
{
  const draftTables = (...migrations) => {
    const database = new DatabaseSync(":memory:");
    try {
      for (const sql of migrations) database.exec(sql);
      const objects = database
        .prepare(
          "SELECT type,name,CASE type WHEN 'trigger' THEN sql END AS sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
        )
        .all();
      return objects.map((object) => ({
        ...object,
        columns: database
          .prepare(
            'SELECT name,type,"notnull",dflt_value,pk FROM pragma_table_info(?)',
          )
          .all(object.name)
          .map((column) => ({ ...column })),
      }));
    } finally {
      database.close();
    }
  };
  const moved = draftTables(draftsDatabaseMigration, draftsDatabaseMigration);
  assert.deepEqual(
    moved.filter(({ name }) => name !== "editorial_draft_moves"),
    draftTables(privateDraftMigration, draftBaseMigration),
    "the private draft tables must match the ones they replace",
  );
}
const empty = new DatabaseSync(":memory:");
try {
  empty.exec(migration);
  empty.exec(contractMigration);
  empty.exec(privateDraftMigration);
  empty.exec(privateDraftMigration);
  // A draft saved before 0005 keeps its row and reads as having no known base.
  empty.exec(
    "INSERT INTO editorial_drafts VALUES ('store','key','source','commit','hash',1,0,NULL)",
  );
  empty.exec(draftBaseMigration);
  assert.deepEqual(
    { ...empty.prepare("SELECT * FROM editorial_drafts").get() },
    {
      store: "store",
      key: "key",
      source: "source",
      baseCommit: "commit",
      baseFileHash: "hash",
      revision: 1,
      updatedAt: 0,
      discardedAt: null,
      basePublicationId: null,
      baseSourceSha256: null,
    },
  );
  assert.equal(
    empty.prepare("SELECT count(*) n FROM editorial_draft_history").get().n,
    0,
  );
  // History refuses deletes, and dropping the copies still works. Only the
  // published tables and their triggers are left.
  empty.exec("INSERT INTO editorial_draft_history VALUES ('store','key',1,'')");
  assert.throws(() => empty.exec("DELETE FROM editorial_draft_history"));
  empty.exec(dropDraftCopiesMigration);
  assert.deepEqual(
    empty
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table','trigger') AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map(({ name }) => name),
    [
      "editorial_published_active",
      "editorial_published_inventory",
      "editorial_published_revisions",
      "editorial_published_revisions_no_delete",
      "editorial_published_revisions_no_update",
    ],
  );
  assert.equal(
    empty.prepare("SELECT version FROM editorial_published_inventory").get()
      .version,
    0,
  );
  assert.equal(
    empty
      .prepare("SELECT COUNT(*) AS count FROM editorial_published_revisions")
      .get().count,
    0,
  );
  const column = empty
    .prepare("PRAGMA table_info(editorial_published_revisions)")
    .all()
    .find((item) => item.name === "content_schema_version");
  assert.equal(column.notnull, 1);
  assert.equal(column.dflt_value, "1");
} finally {
  empty.close();
}
const db = new DatabaseSync(":memory:");
try {
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(migration);
  const originalSchema = db
    .prepare(
      "SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
    )
    .all();
  db.exec(migration);
  assert.equal(
    db.prepare("SELECT version FROM editorial_published_inventory").get()
      .version,
    0,
  );
  db.prepare(
    "INSERT INTO editorial_published_revisions VALUES (?,?,?,?,?,?,?,?,?)",
  ).run(
    "proof-op",
    "writing",
    "fixture",
    "synthetic public source",
    1,
    "a".repeat(64),
    "2026-09-12T00:00:00Z",
    null,
    0,
  );
  db.prepare("INSERT INTO editorial_published_active VALUES (?,?,?)").run(
    "writing",
    "fixture",
    "proof-op",
  );
  db.exec(
    "UPDATE editorial_published_inventory SET version = 1 WHERE singleton = 1",
  );
  const before = db
    .prepare("SELECT * FROM editorial_published_revisions")
    .all();
  for (let rerun = 0; rerun < 3; rerun++) db.exec(migration);
  assert.deepEqual(
    db.prepare("SELECT * FROM editorial_published_revisions").all(),
    before,
  );
  assert.equal(
    db.prepare("SELECT version FROM editorial_published_inventory").get()
      .version,
    1,
  );
  assert.equal(
    db.prepare("SELECT publication_id FROM editorial_published_active").get()
      .publication_id,
    "proof-op",
  );
  assert.deepEqual(
    db
      .prepare(
        "SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
      )
      .all(),
    originalSchema,
  );
  assert.throws(
    () =>
      db.exec(
        "UPDATE editorial_published_revisions SET source = 'replacement'",
      ),
    /immutable/,
  );
  assert.throws(
    () => db.exec("DELETE FROM editorial_published_revisions"),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO editorial_published_revisions VALUES (?,?,?,?,?,?,?,?,?)",
        )
        .run(
          "proof-op",
          "writing",
          "fixture",
          "duplicate",
          2,
          "b".repeat(64),
          "2026-09-12T00:00:00Z",
          null,
          0,
        ),
    /UNIQUE/,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  // Apply 0002 exactly once; migration ledgers, not requests, own this ALTER.
  db.exec(contractMigration);
  assert.deepEqual(
    db
      .prepare("SELECT * FROM editorial_published_revisions")
      .all()
      .map((row) => ({ ...row })),
    before.map((row) => ({ ...row, content_schema_version: 1 })),
  );
  assert.equal(
    db.prepare("SELECT version FROM editorial_published_inventory").get()
      .version,
    1,
  );
  assert.equal(
    db.prepare("SELECT publication_id FROM editorial_published_active").get()
      .publication_id,
    "proof-op",
  );
  // Old named-column inserts still receive the supported v1 default.
  db.prepare(
    `INSERT INTO editorial_published_revisions
    (publication_id,record_kind,record_id,source,revision,source_sha256,published_at,expected_publication_id,expected_inventory_version)
    VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(
    "old-writer",
    "writing",
    "fixture",
    "older writer",
    2,
    "b".repeat(64),
    "2026-09-13T00:00:00Z",
    "proof-op",
    1,
  );
  assert.equal(
    db
      .prepare(
        "SELECT content_schema_version FROM editorial_published_revisions WHERE publication_id = 'old-writer'",
      )
      .get().content_schema_version,
    1,
  );
  assert.throws(
    () =>
      db.exec(
        "UPDATE editorial_published_revisions SET content_schema_version = 2",
      ),
    /immutable/,
  );
  assert.throws(
    () => db.exec("DELETE FROM editorial_published_revisions"),
    /immutable/,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  console.log(
    "CONTENT_DB migration proof passed: ordered schema parity, empty/populated 0001-to-0002 migration, old-writer defaults, exact revision and pointer preservation, immutable history, unique operation IDs, foreign keys. Local SQLite only.",
  );
} finally {
  db.close();
}
