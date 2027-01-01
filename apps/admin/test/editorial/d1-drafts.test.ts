/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { D1DraftRepository } from "../../src/editorial/d1-drafts";
import { sha256HexSync } from "../../src/lib/crypto";
import type { SaveDraft } from "../../src/editorial/draft-store";
import { inspectEditorialMediaAdmission } from "../../src/editorial/media-store";
const record = { kind: "writing", id: "migration-fixture" } as const;
const input = (source = "unfinished: [", expectedRevision = 0): SaveDraft => ({
  record,
  source,
  expectedRevision,
  basePublicationId: null,
  baseSourceSha256: "a".repeat(64),
  requestId: crypto.randomUUID(),
});
it("commits saves and retries once, retains concurrent losing text and paginates history", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const first = input();
  const [a, b] = await Promise.all([
    instance.save(first),
    instance.save(first),
  ]);
  expect(a).toEqual(b);
  expect(a.ok).toBe(true);
  const [c, d] = await Promise.all([
    instance.save(input("one", 1)),
    instance.save(input("two", 1)),
  ]);
  expect([c, d].filter((r) => r.ok)).toHaveLength(1);
  const failure = [c, d].find((r) => !r.ok);
  if (!failure || failure.ok || failure.code !== "revision_conflict")
    throw new Error("expected conflict");
  expect(
    (await instance.conflict(record, failure.conflictId))?.source,
  ).not.toEqual(failure.current?.source);
  expect(await instance.save({ ...first, source: "reused" })).toEqual({
    ok: false,
    code: "idempotency_key_reused",
  });
  expect(await instance.save(first)).toEqual(a);
  const page = await instance.historyPage(record, { limit: 1 });
  expect(page.nextBeforeRevision).toBe(2);
  expect(
    (await instance.historyPage(record, { beforeRevision: 2 })).history[0]
      ?.revision,
  ).toBe(1);
  expect((await instance.discard(record, 2)).discardedAt).not.toBeNull();
  expect((await instance.restore(record, 3)).discardedAt).toBeNull();
  expect(await instance.history(record)).toHaveLength(4);
});
it("stores new immutable uploads in private R2", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const bytes = Uint8Array.from(
    Buffer.from(
      "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
      "base64",
    ),
  );
  const admission = inspectEditorialMediaAdmission(bytes);
  expect(admission.ok).toBe(true);
  if (!admission.ok) return;
  const saved = await instance.saveMedia(bytes);
  expect(saved.ok).toBe(true);
  expect(
    await env.DRAFTS_MEDIA.head(`editorial-private/${admission.media.id}`),
  ).not.toBeNull();
  expect((await instance.readMedia(admission.media.id))?.bytes).toEqual(bytes);
  const broken = bytes.slice();
  broken[broken.length - 1] = 0;
  expect(inspectEditorialMediaAdmission(broken).ok).toBe(false);
  await expect(
    env.DRAFTS_DB.prepare("DELETE FROM editorial_draft_history").run(),
  ).rejects.toThrow();
});

it("rejects legacy conflict request IDs reused across records", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const request = input("same text", 0);
  // Left by a release that recorded no identity for a conflict.
  await env.DRAFTS_DB.prepare(
    "INSERT INTO editorial_draft_conflicts VALUES (?,?,?,?,?,?)",
  )
    .bind(
      instance.id.toString(),
      request.requestId,
      "content/public/writing/other-record.md",
      request.source,
      request.expectedRevision,
      100,
    )
    .run();
  expect(await instance.save(request)).toEqual({
    ok: false,
    code: "idempotency_key_reused",
  });
  expect(await instance.get(record)).toBeNull();
  expect(
    await instance.save({
      ...request,
      record: { kind: "writing", id: "other-record" },
    }),
  ).toEqual({ ok: false, code: "save_reconciliation_required" });
});

it("keeps and reads no copy of a draft or image in the object", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  expect((await instance.save(input())).ok).toBe(true);
  await runInDurableObject(instance, async (_, state) => {
    const tables = state.storage.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table'",
      )
      .toArray()
      .map((row) => row.name);
    for (const old of ["drafts", "revisions", "conflicts", "save_requests"])
      expect(tables).not.toContain(old);
  });
});

it("moves a draft base forward only, and never touches authored text", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const saved = await instance.save(input("authored"));
  if (!saved.ok) throw new Error("fixture");
  const drafts = new D1DraftRepository(env.DRAFTS_DB, instance.id.toString());
  await drafts.updateBase(record, "public two", "publication-2", 2);
  const current = await instance.get(record);
  expect(current).toEqual({
    ...saved.draft,
    basePublicationId: "publication-2",
    baseSourceSha256: sha256HexSync("public two"),
  });
  await drafts.updateBase(record, "public one", "publication-1", 1);
  expect(await instance.get(record)).toEqual(current);
  expect(await instance.history(record)).toEqual([saved.draft]);
});

it("no longer writes the old Git fields", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const store = instance.id.toString();
  await instance.save(input("one"));
  const drafts = new D1DraftRepository(env.DRAFTS_DB, store);
  await drafts.updateBase(record, "public", "publication-1", 1);
  expect(
    await env.DRAFTS_DB.prepare(
      "SELECT baseCommit,baseFileHash FROM editorial_drafts WHERE store=?",
    )
      .bind(store)
      .first(),
  ).toEqual({ baseCommit: "0".repeat(40), baseFileHash: null });
  const entry = await env.DRAFTS_DB.prepare(
    "SELECT snapshot FROM editorial_draft_history WHERE store=?",
  )
    .bind(store)
    .first<{ snapshot: string }>();
  expect(Object.keys(JSON.parse(entry!.snapshot)).sort()).toEqual([
    "basePublicationId",
    "baseSourceSha256",
    "discardedAt",
    "key",
    "revision",
    "source",
    "updatedAt",
  ]);
});

it("replays an evicted save from history without undoing a later discard", async () => {
  const instance = env.EDITORIAL.getByName(crypto.randomUUID());
  const request = input("first");
  const original = await instance.save(request);
  expect(original.ok).toBe(true);
  expect((await instance.save(input("second", 1))).ok).toBe(true);
  const discarded = await instance.discard(record, 2);

  // Simulate receipt eviction without making 100 more saves.
  const removed = await env.DRAFTS_DB.prepare(
    "DELETE FROM editorial_draft_requests WHERE store=? AND id=?",
  )
    .bind(instance.id.toString(), request.requestId)
    .run();
  expect(removed.meta.changes).toBe(1);
  expect(await instance.save(request)).toEqual(original);
  expect(await instance.save({ ...request, source: "different" })).toEqual({
    ok: false,
    code: "idempotency_key_reused",
  });
  expect(await instance.get(record)).toEqual(discarded);
  expect(await instance.history(record)).toHaveLength(3);
});
