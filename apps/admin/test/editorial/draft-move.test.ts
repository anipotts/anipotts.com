/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { evictDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { moveDrafts, moveImages } from "../../src/editorial/draft-move";
import {
  EditorialMediaStore,
  PRIVATE_MEDIA_PREFIX,
} from "../../src/editorial/media-store";

const TABLES = [
  "editorial_drafts",
  "editorial_draft_history",
  "editorial_draft_conflicts",
  "editorial_draft_requests",
  "editorial_draft_identities",
  "editorial_draft_bases",
  "editorial_draft_imports",
];
const record = { kind: "writing", id: "moved" } as const;
const key = "content/public/writing/moved.md";
const source = 'quotes " and \\ and\nlines, é, 🎈 and [';
const gif = Uint8Array.from(
  Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64",
  ),
);

/** Rows the live release left in CONTENT_DB, old and new column styles. */
async function seed(store: string, revisions = 60) {
  const db = env.CONTENT_DB;
  const snapshot = (revision: number) =>
    JSON.stringify({
      key,
      source: `${source}${revision}`,
      baseCommit: "a".repeat(40),
      baseFileHash: null,
      revision,
      updatedAt: revision,
      discardedAt: null,
    });
  await db.batch([
    db
      .prepare("INSERT INTO editorial_drafts VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(
        store,
        key,
        `${source}${revisions}`,
        "a".repeat(40),
        null,
        revisions,
        revisions,
        null,
        "publication-1",
        "b".repeat(64),
      ),
    ...Array.from({ length: revisions }, (_, index) =>
      db
        .prepare("INSERT INTO editorial_draft_history VALUES (?,?,?,?)")
        .bind(store, key, index + 1, snapshot(index + 1)),
    ),
    db
      .prepare("INSERT INTO editorial_draft_conflicts VALUES (?,?,?,?,?,?)")
      .bind(store, "conflict", key, "losing text", 1, 5),
    // Written out of id order: receipts are pruned oldest first.
    ...["z", "a"].map((id) =>
      db
        .prepare("INSERT INTO editorial_draft_requests VALUES (?,?,?,?,?)")
        .bind(store, id, key, "hash", "{}"),
    ),
    db
      .prepare(
        "INSERT INTO editorial_draft_identities VALUES (?,?,?,?,?,?,?,?)",
      )
      .bind(store, "identity", key, "hash", null, "accepted", 1, null),
    db
      .prepare("INSERT INTO editorial_draft_bases VALUES (?,?,?,?)")
      .bind(store, key, "publication-1", 1),
    db
      .prepare("INSERT INTO editorial_draft_imports VALUES (?,?,?)")
      .bind(store, 7, "{}"),
  ]);
}
const dump = (db: D1Database, store: string) =>
  Promise.all(
    TABLES.map(async (table) => {
      const { results } = await db
        .prepare(`SELECT * FROM ${table} WHERE store=? ORDER BY rowid`)
        .bind(store)
        .all();
      return [table, results];
    }),
  );
const moves = async (store: string) =>
  (
    await env.DRAFTS_DB.prepare(
      "SELECT part,summary FROM editorial_draft_moves WHERE store=? ORDER BY part",
    )
      .bind(store)
      .all<{ part: string; summary: string }>()
  ).results;

it("moves every private row on first use, and later saves stay private", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const store = instance.id.toString();
  await seed(store);
  const before = await dump(env.CONTENT_DB, store);

  expect((await instance.get(record))?.source).toBe(`${source}60`);
  expect(await dump(env.DRAFTS_DB, store)).toEqual(before);
  const [move] = await moves(store);
  expect(move?.part).toBe("drafts");
  const summary = JSON.parse(move!.summary);
  expect(Object.keys(summary).sort()).toEqual([...TABLES].sort());
  expect(summary.editorial_draft_history).toEqual({
    rows: 60,
    sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
  });

  const saved = await instance.save({
    record,
    source: "after the move",
    expectedRevision: 60,
    basePublicationId: "publication-1",
    baseSourceSha256: "b".repeat(64),
    requestId: crypto.randomUUID(),
  });
  expect(saved.ok).toBe(true);
  // The old copy is untouched, and a restart does not copy it over the new one.
  expect(await dump(env.CONTENT_DB, store)).toEqual(before);
  await evictDurableObject(instance);
  expect((await instance.get(record))?.source).toBe("after the move");
});

it("moves the largest draft whose text is all quotes", async () => {
  const store = crypto.randomUUID();
  // D1 refuses a value over 2,000,000 bytes. The local database does not.
  const limited = new Proxy(env.DRAFTS_DB, {
    get(target, name) {
      if (name === "prepare")
        return (sql: string) => {
          const statement = target.prepare(sql);
          const bind = statement.bind.bind(statement);
          statement.bind = (...values: unknown[]) => {
            for (const value of values)
              if (new Blob([String(value)]).size > 2_000_000)
                throw new Error("SQLITE_TOOBIG");
            return bind(...values);
          };
          return statement;
        };
      const value = Reflect.get(target, name);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  // JSON escapes each quote once in the snapshot, so it is near 1 MB.
  const large = '"'.repeat(524_288);
  await env.CONTENT_DB.prepare(
    "INSERT INTO editorial_draft_history VALUES (?,?,?,?)",
  )
    .bind(store, key, 1, JSON.stringify({ key, source: large, revision: 1 }))
    .run();
  await moveDrafts(env.CONTENT_DB, limited, store);
  expect(await dump(env.DRAFTS_DB, store)).toEqual(
    await dump(env.CONTENT_DB, store),
  );
});

it("stops when a rolled back release saved to the old store", async () => {
  const store = crypto.randomUUID();
  await seed(store, 2);
  await moveDrafts(env.CONTENT_DB, env.DRAFTS_DB, store);
  await moveDrafts(env.CONTENT_DB, env.DRAFTS_DB, store);
  await env.CONTENT_DB.prepare(
    "UPDATE editorial_drafts SET updatedAt=? WHERE store=?",
  )
    .bind(Date.now() + 1000, store)
    .run();
  await expect(
    moveDrafts(env.CONTENT_DB, env.DRAFTS_DB, store),
  ).rejects.toThrow("draft_move_stale");
});

it("finishes a copy that stopped partway", async () => {
  const store = crypto.randomUUID();
  await seed(store);
  let batches = 0;
  const failing = new Proxy(env.DRAFTS_DB, {
    get(target, name) {
      if (name === "prepare")
        return (sql: string) => {
          if (sql.includes("INTO editorial_draft_conflicts") && !batches++)
            throw new Error("synthetic outage");
          return target.prepare(sql);
        };
      const value = Reflect.get(target, name);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await expect(moveDrafts(env.CONTENT_DB, failing, store)).rejects.toThrow(
    "synthetic outage",
  );
  expect(await moves(store)).toEqual([]);
  await moveDrafts(env.CONTENT_DB, failing, store);
  expect(await dump(env.DRAFTS_DB, store)).toEqual(
    await dump(env.CONTENT_DB, store),
  );
});

it("refuses to finish when the copy differs from the source", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const store = instance.id.toString();
  await seed(store, 2);
  await env.DRAFTS_DB.prepare(
    "INSERT INTO editorial_draft_history VALUES (?,?,?,?)",
  )
    .bind(store, key, 1, "not the same text")
    .run();
  const before = await dump(env.CONTENT_DB, store);
  await expect(
    moveDrafts(env.CONTENT_DB, env.DRAFTS_DB, store),
  ).rejects.toThrow("draft_move_mismatch");
  expect(await moves(store)).toEqual([]);
  expect(await dump(env.CONTENT_DB, store)).toEqual(before);
});

it("moves private images and leaves published ones where they are", async () => {
  const store = crypto.randomUUID();
  const saved = await new EditorialMediaStore(env.CONTENT_MEDIA).save(gif);
  if (!saved.ok) throw new Error("fixture");
  await env.CONTENT_MEDIA.put(saved.media.id, gif);
  await moveImages(env.CONTENT_MEDIA, env.DRAFTS_MEDIA, env.DRAFTS_DB, store);
  const { objects } = await env.DRAFTS_MEDIA.list();
  expect(objects.map((object) => object.key)).toEqual([
    `${PRIVATE_MEDIA_PREFIX}${saved.media.id}`,
  ]);
  expect(
    (await new EditorialMediaStore(env.DRAFTS_MEDIA).read(saved.media.id))
      ?.bytes,
  ).toEqual(gif);
  expect(
    await env.CONTENT_MEDIA.head(`${PRIVATE_MEDIA_PREFIX}${saved.media.id}`),
  ).not.toBeNull();
  expect(await moves(store)).toEqual([
    {
      part: "images",
      summary: JSON.stringify({ objects: 1, ids: [saved.media.id] }),
    },
  ]);
});

it("copies an image a rolled back release saved to the old store", async () => {
  const store = crypto.randomUUID();
  const move = () =>
    moveImages(env.CONTENT_MEDIA, env.DRAFTS_MEDIA, env.DRAFTS_DB, store);
  await move();
  const before = await moves(store);
  // A different frame delay makes this another image.
  const later = gif.slice();
  later[24] = 5;
  const saved = await new EditorialMediaStore(env.CONTENT_MEDIA).save(later);
  if (!saved.ok) throw new Error("fixture");
  const target = new EditorialMediaStore(env.DRAFTS_MEDIA);
  expect(await target.read(saved.media.id)).toBeNull();
  await move();
  expect((await target.read(saved.media.id))?.bytes).toEqual(later);
  expect(await moves(store)).toEqual(before);
});

it("stops when a private image does not match its name", async () => {
  const store = crypto.randomUUID();
  const wrong = `${PRIVATE_MEDIA_PREFIX}${"0".repeat(64)}.gif`;
  await env.CONTENT_MEDIA.put(wrong, gif);
  try {
    await expect(
      moveImages(env.CONTENT_MEDIA, env.DRAFTS_MEDIA, env.DRAFTS_DB, store),
    ).rejects.toThrow();
    expect(await moves(store)).toEqual([]);
  } finally {
    await env.CONTENT_MEDIA.delete(wrong);
  }
});
