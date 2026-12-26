import { createHash } from "node:crypto";
import {
  EditorialMediaStore,
  inspectEditorialMediaAdmission,
  PRIVATE_MEDIA_PREFIX,
} from "./media-store";

/**
 * The one copy of private drafts and images out of the stores the public
 * Worker also binds. The draft object runs it before its first read or write,
 * and every draft call goes through that object, so nothing can change the
 * source while it is copied. A failed copy records nothing: calls fail, the
 * source stays as it was, and the next call starts the copy again.
 *
 * Nothing here deletes or changes the source.
 */

/** Columns in a fixed order, primary key first. `append` rows never change. */
const TABLES = [
  {
    name: "editorial_draft_history",
    key: ["key", "revision"],
    columns: ["key", "revision", "snapshot"],
    append: true,
  },
  {
    name: "editorial_drafts",
    key: ["key"],
    columns: [
      "key",
      "source",
      "baseCommit",
      "baseFileHash",
      "basePublicationId",
      "baseSourceSha256",
      "revision",
      "updatedAt",
      "discardedAt",
    ],
  },
  {
    name: "editorial_draft_conflicts",
    key: ["id"],
    columns: ["id", "key", "source", "expectedRevision", "createdAt"],
  },
  {
    name: "editorial_draft_requests",
    key: ["id"],
    columns: ["id", "key", "payloadHash", "result"],
  },
  {
    name: "editorial_draft_identities",
    key: ["id"],
    columns: [
      "id",
      "key",
      "payloadHash",
      "clientHash",
      "outcome",
      "revision",
      "legacyResult",
    ],
  },
  {
    name: "editorial_draft_bases",
    key: ["key"],
    columns: ["key", "publicationId", "inventoryVersion"],
  },
  {
    name: "editorial_draft_imports",
    key: ["store"],
    columns: ["completedAt", "counts"],
  },
] as const satisfies readonly {
  name: string;
  key: readonly string[];
  columns: readonly string[];
  append?: true;
}[];
type Table = (typeof TABLES)[number];
type Row = Record<string, string | number | null>;
export type TableProof = { rows: number; sha256: string };

const PAGE_ROWS = 25;
/** D1 takes at most 2 MB in one bound value. */
const INSERT_BYTES = 1_000_000;

async function* pages(
  db: D1Database,
  store: string,
  table: Table,
  order: string,
) {
  for (let offset = 0; ; offset += PAGE_ROWS) {
    const { results } = await db
      .prepare(
        `SELECT ${table.columns.join(",")} FROM ${table.name} WHERE store=? ORDER BY ${order} LIMIT ? OFFSET ?`,
      )
      .bind(store, PAGE_ROWS, offset)
      .all<Row>();
    if (results.length) yield results;
    if (results.length < PAGE_ROWS) return;
  }
}

/** SHA-256 over one JSON array per row, in primary key order. */
async function proof(
  db: D1Database,
  store: string,
  table: Table,
): Promise<TableProof> {
  const digest = createHash("sha256");
  let rows = 0;
  for await (const page of pages(db, store, table, table.key.join(",")))
    for (const row of page) {
      digest.update(
        `${JSON.stringify(table.columns.map((name) => row[name]))}\n`,
      );
      rows++;
    }
  return { rows, sha256: digest.digest("hex") };
}

async function insert(
  db: D1Database,
  store: string,
  table: Table,
  rows: Row[],
) {
  const statement = db.prepare(
    `INSERT ${"append" in table ? "OR IGNORE " : ""}INTO ${table.name} (store,${table.columns.join(",")}) SELECT ?1,${table.columns.map((name) => `json_extract(value,'$.${name}')`).join(",")} FROM json_each(?2) ORDER BY CAST(json_each.key AS INTEGER)`,
  );
  const encoder = new TextEncoder();
  let batch: string[] = [];
  let bytes = 0;
  const flush = async () => {
    if (batch.length) await statement.bind(store, `[${batch.join(",")}]`).run();
    batch = [];
    bytes = 0;
  };
  for (const row of rows) {
    const json = JSON.stringify(row);
    const size = encoder.encode(json).byteLength + 1;
    if (bytes + size > INSERT_BYTES) await flush();
    batch.push(json);
    bytes += size;
  }
  await flush();
}

const recorded = (db: D1Database, store: string, part: string) =>
  db
    .prepare(
      "SELECT completedAt,summary FROM editorial_draft_moves WHERE store=? AND part=?",
    )
    .bind(store, part)
    .first<{ completedAt: number; summary: string }>();

const record = (
  db: D1Database,
  store: string,
  part: string,
  summary: unknown,
) =>
  db
    .prepare("INSERT INTO editorial_draft_moves VALUES (?,?,?,?)")
    .bind(store, part, Date.now(), JSON.stringify(summary))
    .run();

export async function moveDrafts(
  from: D1Database,
  to: D1Database,
  store: string,
): Promise<void> {
  const done = await recorded(to, store, "drafts");
  if (done) {
    // Only a rolled back release writes the source after the copy. Its drafts
    // are newer than these, so stop instead of showing the older text.
    const latest = await from
      .prepare(
        "SELECT MAX(updatedAt) AS updatedAt FROM editorial_drafts WHERE store=?",
      )
      .bind(store)
      .first<{ updatedAt: number | null }>();
    if ((latest?.updatedAt ?? 0) > done.completedAt)
      throw new Error("draft_move_stale");
    return;
  }
  // An attempt that stopped early may have left rows. History cannot be
  // deleted, and its rows never change, so a copied one is skipped instead.
  await to.batch(
    TABLES.filter((table) => !("append" in table)).map((table) =>
      to.prepare(`DELETE FROM ${table.name} WHERE store=?`).bind(store),
    ),
  );
  const summary: Record<string, TableProof> = {};
  for (const table of TABLES) {
    // rowid order: pruning old save receipts depends on it.
    for await (const page of pages(from, store, table, "rowid"))
      await insert(to, store, table, page);
    const [source, copy] = [
      await proof(from, store, table),
      await proof(to, store, table),
    ];
    if (source.rows !== copy.rows || source.sha256 !== copy.sha256)
      throw new Error("draft_move_mismatch");
    summary[table.name] = copy;
  }
  await record(to, store, "drafts", summary);
}

/** Images are named by their own hash, so a copy proves itself on read. */
export async function moveImages(
  from: R2Bucket,
  to: R2Bucket,
  db: D1Database,
  store: string,
): Promise<void> {
  if (await recorded(db, store, "images")) return;
  const target = new EditorialMediaStore(to);
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await from.list({ prefix: PRIVATE_MEDIA_PREFIX, cursor });
    for (const { key } of page.objects) {
      const id = key.slice(PRIVATE_MEDIA_PREFIX.length);
      if (!(await target.read(id))) {
        const object = await from.get(key);
        const bytes = object && new Uint8Array(await object.arrayBuffer());
        const admission = bytes && inspectEditorialMediaAdmission(bytes);
        if (!admission?.ok || admission.media.id !== id)
          throw new Error("image_move_mismatch");
        await target.save(bytes!);
        if (!(await target.read(id))) throw new Error("image_move_mismatch");
      }
      ids.push(id);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await record(db, store, "images", { objects: ids.length, ids: ids.sort() });
}
