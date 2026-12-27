/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type {
  EditorialDraftStore,
  SaveDraft,
} from "../../src/editorial/draft-store";
import { sha256HexSync } from "../../src/lib/crypto";

const record = { kind: "page", id: "home" } as const;
function request(source = "unfinished: ["): SaveDraft {
  return {
    record,
    source,
    expectedRevision: 0,
    basePublicationId: "publication-1",
    baseSourceSha256: "b".repeat(64),
    requestId: crypto.randomUUID(),
  };
}
function store() {
  return env.EDITORIAL.getByName(crypto.randomUUID());
}
type Store = ReturnType<typeof store>;
/** Runs one statement against this store's rows. `?1` is the store id. */
const d1 = (instance: Store, sql: string, ...values: unknown[]) =>
  env.DRAFTS_DB.prepare(sql)
    .bind(instance.id.toString(), ...values)
    .all();
/** The same against CONTENT_DB, where releases before the move kept drafts. */
const oldD1 = (instance: Store, sql: string, ...values: unknown[]) =>
  env.CONTENT_DB.prepare(sql)
    .bind(instance.id.toString(), ...values)
    .all();
/** Moves the server-derived base in place, as a publication acknowledgment does. */
const advanceBase = (instance: Store) =>
  d1(
    instance,
    "UPDATE editorial_drafts SET basePublicationId = ?2, baseSourceSha256 = ?3 WHERE store = ?1",
    "publication-2",
    "d".repeat(64),
  );
const unknownBase = { basePublicationId: null, baseSourceSha256: null };
/** Writes a first save the way releases before migration 0005 and clientHash
 * did, and returns the draft as it should read now. */
async function savedBeforeChange(instance: Store, input: SaveDraft) {
  const key = "content/public/pages/home.md";
  const old = { baseCommit: "a".repeat(40), baseFileHash: "e".repeat(40) };
  const saved = {
    key,
    source: input.source,
    revision: 1,
    updatedAt: 1,
    discardedAt: null,
  };
  await oldD1(
    instance,
    "INSERT INTO editorial_drafts (store,key,source,baseCommit,baseFileHash,revision,updatedAt) VALUES (?1,?2,?3,?4,?5,1,1)",
    key,
    input.source,
    old.baseCommit,
    old.baseFileHash,
  );
  await oldD1(
    instance,
    "INSERT INTO editorial_draft_history VALUES (?1,?2,1,?3)",
    key,
    JSON.stringify({ ...saved, ...old }),
  );
  await oldD1(
    instance,
    "INSERT INTO editorial_draft_identities VALUES (?1,?2,?3,?4,NULL,'saved',1,NULL)",
    input.requestId,
    key,
    sha256HexSync(
      JSON.stringify({
        key,
        source: input.source,
        expectedRevision: input.expectedRevision,
        ...old,
      }),
    ),
  );
  return { ...saved, ...unknownBase };
}
const receipts = async (instance: Store, id: string) =>
  (
    await d1(
      instance,
      "SELECT id FROM editorial_draft_requests WHERE store = ?1 AND id = ?2",
      id,
    )
  ).results;

describe("private D1 drafts", () => {
  it("persists invalid intermediate source through a fresh stub", async () => {
    const name = crypto.randomUUID();
    const first = env.EDITORIAL.getByName(name);
    const saved = await first.save(request());
    expect(saved.ok).toBe(true);
    await evictDurableObject(first);
    const reopened = env.EDITORIAL.getByName(name);
    expect((await reopened.get(record))?.source).toBe("unfinished: [");
    expect(await reopened.history(record)).toHaveLength(1);
  });
  it("refuses writes while the store is fenced and keeps the saved draft", async () => {
    const instance = store();
    await instance.save(request());
    const setPhase = (phase: string) =>
      runInDurableObject(instance, (_object, state) => {
        state.storage.sql.exec(
          "UPDATE editorial_recovery_control SET phase = ? WHERE singleton = 1",
          phase,
        );
      });
    const next = { ...request("edited"), expectedRevision: 1 };
    await setPhase("blocked");
    await runInDurableObject(instance, async (object: EditorialDraftStore) => {
      await expect(object.save(next)).rejects.toThrow("recovery_write_fenced");
    });
    expect((await instance.get(record))?.revision).toBe(1);
    await setPhase("open");
    expect((await instance.save(next)).ok).toBe(true);
  });
  it("reconciles repeated saves to one revision", async () => {
    const instance = store();
    const input = request();
    const [a, b] = await Promise.all([
      instance.save(input),
      instance.save(input),
    ]);
    expect(a).toEqual(b);
    expect((await instance.get(record))?.revision).toBe(1);
    expect(await instance.history(record)).toHaveLength(1);
  });
  it("rejects reuse of an idempotency key for different bytes", async () => {
    const instance = store();
    const input = request();
    await instance.save(input);
    expect(await instance.save({ ...input, source: "different" })).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
  });
  it("retains the losing source when two devices save the same base", async () => {
    const instance = store();
    const results = await Promise.all([
      instance.save(request("device one")),
      instance.save(request("device two")),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const conflict = results.find((r) => !r.ok)!;
    if (conflict.ok || conflict.code !== "revision_conflict")
      throw new Error("expected conflict");
    const retained = await instance.conflict(record, conflict.conflictId);
    expect(retained?.source).not.toBe(conflict.current?.source);
    expect([retained?.source, conflict.current?.source].sort()).toEqual([
      "device one",
      "device two",
    ]);
  });
  it("cannot silently change the published base during autosave", async () => {
    const instance = store();
    const input = request();
    await instance.save(input);
    expect(
      await instance.save({
        ...input,
        requestId: crypto.randomUUID(),
        expectedRevision: 1,
        basePublicationId: "publication-2",
      }),
    ).toEqual({ ok: false, code: "draft_base_changed" });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("discard is recoverable and stale saves cannot reactivate it", async () => {
    const instance = store();
    const input = request();
    await instance.save(input);
    const discarded = await instance.discard(record, 1);
    expect(discarded.discardedAt).not.toBeNull();
    const stale = await instance.save({
      ...input,
      requestId: crypto.randomUUID(),
      expectedRevision: 1,
    });
    expect(stale.ok).toBe(false);
    const restored = await instance.restore(record, 2);
    expect(restored.source).toBe(input.source);
    expect(restored.discardedAt).toBeNull();
    expect(restored.revision).toBe(3);
  });
  it("retains all authored revisions with stable bounded history pages", async () => {
    const instance = store();
    const input = request();
    for (let revision = 0; revision < 105; revision++) {
      await instance.save({
        ...input,
        source: `revision ${revision + 1}`,
        expectedRevision: revision,
        requestId: crypto.randomUUID(),
      });
    }
    expect(await instance.history(record)).toHaveLength(100);
    expect((await instance.get(record))?.source).toBe("revision 105");
    const first = await instance.historyPage(record);
    expect(first.history.map((draft) => draft.revision)).toEqual(
      Array.from({ length: 100 }, (_, index) => 105 - index),
    );
    expect(first.nextBeforeRevision).toBe(6);
    await instance.save({
      ...input,
      source: "newer concurrent save",
      expectedRevision: 105,
      requestId: crypto.randomUUID(),
    });
    const last = await instance.historyPage(record, { beforeRevision: 6 });
    expect(last.history.map((draft) => draft.revision)).toEqual([
      5, 4, 3, 2, 1,
    ]);
    expect(last.history.at(-1)?.source).toBe("revision 1");
    expect(last.nextBeforeRevision).toBeNull();
    await evictDurableObject(instance);
    expect(await instance.historyPage(record, { beforeRevision: 6 })).toEqual(
      last,
    );
  });
  it("replays the original conflict after hot receipts are pruned and rejects changed payloads", async () => {
    const instance = store();
    await instance.save(request("winning source"));
    const losing = request("losing source: 🪴\nunfinished: [");
    const conflict = await instance.save(losing);
    expect(conflict).toMatchObject({ ok: false, code: "revision_conflict" });
    for (let revision = 1; revision <= 105; revision++) {
      expect(
        (
          await instance.save({
            ...request(`later ${revision}`),
            expectedRevision: revision,
          })
        ).ok,
      ).toBe(true);
    }
    expect(await receipts(instance, losing.requestId)).toEqual([]);
    expect(
      (
        await d1(
          instance,
          "SELECT id FROM editorial_draft_identities WHERE store = ?1 AND id = ?2",
          losing.requestId,
        )
      ).results,
    ).toHaveLength(1);
    await evictDurableObject(instance);
    expect(await instance.save(losing)).toEqual(conflict);
    for (const changed of [
      { source: "replacement losing source" },
      { expectedRevision: 106 },
      { record: { kind: "page", id: "work" } as const },
    ]) {
      expect(await instance.save({ ...losing, ...changed })).toEqual({
        ok: false,
        code: "idempotency_key_reused",
      });
    }
    // the published base are read from the stored draft rather than sent
    // by the caller, and a publication acknowledgment rewrites them in place. An otherwise
    // unchanged retry that carries the advanced base is the same request and
    // replays its original outcome.
    expect(
      await instance.save({ ...losing, basePublicationId: "publication-2" }),
    ).toEqual(conflict);
    expect(await instance.rebase(losing)).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect(await instance.conflict(record, losing.requestId)).toEqual({
      source: losing.source,
      expectedRevision: 0,
    });
    expect((await instance.get(record))?.revision).toBe(106);
  });
  it("replays the original accepted revision after hot receipt pruning", async () => {
    const instance = store();
    const original = request("first acknowledged source");
    const saved = await instance.save(original);
    await advanceBase(instance);
    for (let revision = 1; revision <= 100; revision++) {
      await instance.save({
        ...request(`later ${revision}`),
        expectedRevision: revision,
        basePublicationId: "publication-2",
        baseSourceSha256: "d".repeat(64),
      });
    }
    await evictDurableObject(instance);
    expect(await instance.save(original)).toEqual(saved);
    expect(await instance.save({ ...original, source: "different" })).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect((await instance.get(record))?.revision).toBe(101);
  });
  it("replays a retry that resends the publication-advanced base", async () => {
    // homeEditorApi derives the published base from the stored draft, not
    // from the caller, so a genuine retry after a publication carries the new
    // base even though the caller's own request is unchanged.
    const instance = store();
    const original = request("acknowledged before publication");
    const saved = await instance.save(original);
    await advanceBase(instance);
    await d1(instance, "DELETE FROM editorial_draft_requests WHERE store = ?1");
    await evictDurableObject(instance);
    const retry = {
      ...original,
      basePublicationId: "publication-2",
      baseSourceSha256: "d".repeat(64),
    };
    expect(await instance.save(retry)).toEqual(saved);
    // A genuinely different caller request under the same id is still refused.
    expect(await instance.save({ ...retry, source: "different" })).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("replays the hot receipt for a retry that resends the publication-advanced base", async () => {
    // A lost response retried soon after a publication goes live still has its
    // hot receipt. Only the server-derived base moved, so it is the same request.
    const instance = store();
    const original = request("acknowledged before publication");
    const saved = await instance.save(original);
    await advanceBase(instance);
    expect(await receipts(instance, original.requestId)).toHaveLength(1);
    await evictDurableObject(instance);
    const retry = {
      ...original,
      basePublicationId: "publication-2",
      baseSourceSha256: "d".repeat(64),
    };
    expect(await instance.save(retry)).toEqual(saved);
    for (const changed of [
      { source: "different" },
      { expectedRevision: 1 },
      { record: { kind: "page", id: "work" } as const },
    ]) {
      expect(await instance.save({ ...retry, ...changed })).toEqual({
        ok: false,
        code: "idempotency_key_reused",
      });
    }
    expect(await instance.rebase(retry)).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("replays a hot conflict receipt for a retry that resends the publication-advanced base", async () => {
    const instance = store();
    await instance.save(request("winning source"));
    const losing = request("losing source before publication");
    const conflict = await instance.save(losing);
    expect(conflict).toMatchObject({ ok: false, code: "revision_conflict" });
    await advanceBase(instance);
    await evictDurableObject(instance);
    const retry = {
      ...losing,
      basePublicationId: "publication-2",
      baseSourceSha256: "d".repeat(64),
    };
    expect(await instance.save(retry)).toEqual(conflict);
    expect(await instance.save({ ...retry, source: "different" })).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect(await instance.rebase(retry)).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect(await instance.conflict(record, losing.requestId)).toEqual({
      source: losing.source,
      expectedRevision: losing.expectedRevision,
    });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("replays a save made before clientHash and the new base fields", async () => {
    const instance = store();
    const original = request("saved before the change");
    const draft = await savedBeforeChange(instance, original);
    // The retry carries whatever base the server derives today.
    for (const retry of [original, { ...original, ...unknownBase }])
      expect(await instance.save(retry)).toEqual({ ok: true, draft });
    for (const changed of [{ source: "different" }, { expectedRevision: 1 }])
      expect(await instance.save({ ...original, ...changed })).toEqual({
        ok: false,
        code: "idempotency_key_reused",
      });
    expect(await instance.rebase(original)).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("replays a conflict made before clientHash by the text it kept", async () => {
    const instance = store();
    await instance.save(request("winning source"));
    const losing = request("losing before the change");
    const conflict = await instance.save(losing);
    await d1(
      instance,
      "UPDATE editorial_draft_identities SET clientHash = NULL, payloadHash = 'old' WHERE store = ?1 AND id = ?2",
      losing.requestId,
    );
    expect(await instance.save(losing)).toEqual(conflict);
    expect(await instance.save({ ...losing, source: "different" })).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
  });
  it("opens history from before the new base fields without rewriting it", async () => {
    const instance = store();
    const draft = await savedBeforeChange(instance, request("old entry"));
    const entries = (from = d1) =>
      from(
        instance,
        "SELECT snapshot FROM editorial_draft_history WHERE store = ?1 AND revision = 1",
      );
    const before = (await entries(oldD1)).results;
    expect(before).toHaveLength(1);
    await instance.save({ ...request("new entry"), expectedRevision: 1 });
    const history = await instance.history(record);
    expect(history.map((entry) => entry.source)).toEqual([
      "new entry",
      "old entry",
    ]);
    expect(history[1]).toEqual(draft);
    expect((await entries()).results).toEqual(before);
  });
  it("gives an older draft its base on the next save, then holds it", async () => {
    const instance = store();
    await savedBeforeChange(instance, request("old draft"));
    expect(await instance.get(record)).toMatchObject({
      ...unknownBase,
      legacyBaseFileHash: "e".repeat(40),
    });
    // A base that is still unknown is kept that way and never blocks a save.
    await instance.save({
      ...request("still unknown"),
      ...unknownBase,
      expectedRevision: 1,
    });
    expect((await instance.get(record))?.legacyBaseFileHash).toBe(
      "e".repeat(40),
    );
    await instance.save({ ...request("known"), expectedRevision: 2 });
    const known = await instance.get(record);
    expect(known).toMatchObject({
      basePublicationId: "publication-1",
      baseSourceSha256: "b".repeat(64),
    });
    expect(known).not.toHaveProperty("legacyBaseFileHash");
    expect(
      await instance.save({
        ...request("changed base"),
        ...unknownBase,
        expectedRevision: 3,
      }),
    ).toEqual({ ok: false, code: "draft_base_changed" });
  });
  it("rejects a malformed base", async () => {
    const instance = store();
    for (const base of [
      { baseSourceSha256: "b".repeat(40) },
      { baseSourceSha256: null },
      { basePublicationId: "" },
    ])
      expect(await instance.save({ ...request(), ...base })).toEqual({
        ok: false,
        code: "invalid_draft_request",
      });
  });
  it("replays exact conflict metadata after publication advances the active base", async () => {
    const instance = store();
    await instance.save(request("winning source"));
    await advanceBase(instance);
    const losing = request("original losing bytes\nunfinished: [");
    const conflict = await instance.save(losing);
    expect(conflict).toMatchObject({
      current: {
        revision: 1,
        basePublicationId: "publication-2",
        baseSourceSha256: "d".repeat(64),
      },
    });
    for (let revision = 1; revision <= 101; revision++) {
      const result = await instance.save({
        ...request(`later ${revision}`),
        expectedRevision: revision,
        basePublicationId: "publication-2",
        baseSourceSha256: "d".repeat(64),
      });
      expect(result.ok).toBe(true);
    }
    expect(await receipts(instance, losing.requestId)).toEqual([]);
    await evictDurableObject(instance);
    expect(await instance.save(losing)).toEqual(conflict);
    // The advanced base is server-derived, so this is the same request.
    expect(
      await instance.save({ ...losing, basePublicationId: "publication-2" }),
    ).toEqual(conflict);
    expect(await instance.conflict(record, losing.requestId)).toEqual({
      source: losing.source,
      expectedRevision: losing.expectedRevision,
    });
    expect((await instance.get(record))?.revision).toBe(102);
  });
  it("requires comparison when an older compact conflict lost its exact receipt", async () => {
    const instance = store();
    await instance.save(request("winning source"));
    const losing = request("retained losing bytes");
    await instance.save(losing);
    await d1(
      instance,
      "UPDATE editorial_draft_identities SET legacyResult = NULL WHERE store = ?1 AND id = ?2",
      losing.requestId,
    );
    await d1(
      instance,
      "DELETE FROM editorial_draft_requests WHERE store = ?1 AND id = ?2",
      losing.requestId,
    );
    await evictDurableObject(instance);
    expect(await instance.save(losing)).toEqual({
      ok: false,
      code: "save_reconciliation_required",
    });
    expect(await instance.save({ ...losing, source: "different" })).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect(await instance.conflict(record, losing.requestId)).toEqual({
      source: losing.source,
      expectedRevision: losing.expectedRevision,
    });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("retains a conflict against a missing record without substituting the later draft", async () => {
    const instance = store();
    const losing = { ...request("missing base"), expectedRevision: 1 };
    const conflict = await instance.save(losing);
    for (let revision = 0; revision <= 100; revision++) {
      await instance.save({
        ...request(`later ${revision}`),
        expectedRevision: revision,
      });
    }
    expect(await instance.save(losing)).toEqual(conflict);
    expect(conflict).toMatchObject({ current: null });
  });
  it("preserves legacy conflicts whose receipts were already pruned before upgrade", async () => {
    const instance = store();
    await instance.save(request("winning source"));
    const losing = request("original legacy losing bytes");
    await instance.save(losing);
    await d1(
      instance,
      "DELETE FROM editorial_draft_requests WHERE store = ?1 AND id = ?2",
      losing.requestId,
    );
    await d1(
      instance,
      "DELETE FROM editorial_draft_identities WHERE store = ?1 AND id = ?2",
      losing.requestId,
    );
    await evictDurableObject(instance);
    expect(await instance.save(losing)).toEqual({
      ok: false,
      code: "save_reconciliation_required",
    });
    expect(
      await instance.save({ ...losing, source: "new losing bytes" }),
    ).toEqual({
      ok: false,
      code: "idempotency_key_reused",
    });
    expect(await instance.conflict(record, losing.requestId)).toEqual({
      source: losing.source,
      expectedRevision: losing.expectedRevision,
    });
    expect((await instance.get(record))?.revision).toBe(1);
  });
  it("restores a discarded draft after 31 days without changing publication state", async () => {
    const instance = store();
    const input = request("retained private source");
    await instance.save(input);
    await instance.discard(record, 1);
    await d1(
      instance,
      "UPDATE editorial_drafts SET discardedAt = ?2 WHERE store = ?1",
      Date.now() - 31 * 24 * 60 * 60 * 1000,
    );
    await evictDurableObject(instance);
    const restored = await instance.restore(record, 2);
    expect(restored).toMatchObject({
      source: input.source,
      revision: 3,
      discardedAt: null,
    });
    expect(await instance.latestDirectPublication(record)).toBeNull();
    await runInDurableObject(instance, async (local) => {
      await expect(
        (local as unknown as EditorialDraftStore).restore(record, 2),
      ).rejects.toThrow("revision_conflict");
    });
  });
  it("bounds history by bytes and rejects invalid pagination options", async () => {
    const instance = store();
    const source = "🪴".repeat(120_000);
    for (let revision = 0; revision < 10; revision++) {
      await instance.save({ ...request(source), expectedRevision: revision });
    }
    const first = await instance.historyPage(record);
    expect(first.history).toHaveLength(8);
    expect(first.nextBeforeRevision).toBe(3);
    const next = await instance.historyPage(record, {
      beforeRevision: 3,
      limit: 1,
    });
    expect(next.history.map((draft) => draft.revision)).toEqual([2]);
    expect(next.nextBeforeRevision).toBe(2);
    for (const options of [
      { limit: 101 },
      { limit: 0 },
      { limit: 1.5 },
      { beforeRevision: 0 },
    ]) {
      await runInDurableObject(instance, async (local) => {
        await expect(
          (local as unknown as EditorialDraftStore).historyPage(
            record,
            options,
          ),
        ).rejects.toThrow("invalid_history_page");
      });
    }
  });
  it("rejects paths outside the server record map", async () => {
    const instance = store();
    expect(
      await instance.save({
        ...request(),
        record: { kind: "writing", id: "../secret" },
      }),
    ).toEqual({ ok: false, code: "invalid_draft_request" });
  });
});
