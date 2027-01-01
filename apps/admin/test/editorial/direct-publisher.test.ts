/// <reference types="@cloudflare/vitest-plugin/types" />
import { createHash } from "node:crypto";
import { env } from "cloudflare:workers";
import {
  runInDurableObject,
  evictDurableObject,
  runDurableObjectAlarm,
} from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  DIRECT_PUBLICATION_SCHEMA_SQL,
  DIRECT_PUBLICATION_CONTRACT_MIGRATION_SQL,
  getPublishedInventory,
  getPublished,
  getDirectReceipt,
  listPublicationHistory,
  publishDirect,
  type PublicationDatabase,
  type PublicationStatement,
} from "@anipotts/content/editorial/direct-publication";
import type { EditorialDraftStore } from "../../src/editorial/draft-store";
import {
  DirectPublisher,
  type DirectPublisherDependencies,
} from "../../src/editorial/direct-publisher";
import {
  readPublishedBase,
  validatePublishedCandidate,
} from "../../src/lib/editorial-published-base";
import { readEditorialPreviewSource } from "../../src/lib/editorial-preview-source";
import { sampleRecords } from "../support/sample-content";
import {
  type EditorialRecord,
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";
import { newProjectSource } from "../../src/lib/project-draft";
import type { StartDirectPublication } from "../../src/lib/editorial-publication-status";
import {
  sourceIsPublic,
  unpublishedSource,
  type UnpublishableRecord,
} from "../../src/lib/editorial-visibility";

const source =
  "---\ntitle: Test essay\nsummary: Test subtitle\nstatus: published\npublished_at: 2026-09-20\n---\n\nSynthetic body.\n";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const freshRecord = () => ({
  kind: "writing" as const,
  id: `test-${crypto.randomUUID()}`,
});
const save = (record: EditorialRecord, text = source, revision = 0) => ({
  record,
  source: text,
  expectedRevision: revision,
  requestId: crypto.randomUUID(),
  basePublicationId: null,
  baseSourceSha256: "a".repeat(64),
});
const directInput = async (
  record: EditorialRecord,
  text = source,
): Promise<StartDirectPublication> => ({
  record,
  expectedRevision: 1,
  operationId: crypto.randomUUID(),
  reviewedSourceSha256: hash(text),
  expectedPublicationId: null,
  expectedBaselineSha256: (await readPublishedBase(env.CONTENT_DB, record))
    .sourceSha256,
});
const publicTransport: typeof fetch = async (input) => {
  const url = new URL(String(input));
  expect(url.origin).toBe("https://anipotts.com");
  const inventory = await getPublishedInventory(env.CONTENT_DB);
  if (url.pathname.startsWith("/images/editorial/")) {
    const object = await env.CONTENT_MEDIA.get(url.pathname.split("/").at(-1)!);
    return object
      ? new Response(object.body)
      : new Response(null, { status: 404 });
  }
  if (url.pathname !== "/api/content-version")
    return new Response("synthetic public page", {
      headers: { "X-Content-Version": String(inventory.version) },
    });
  const record = inventory.publications.find(
    (entry) =>
      entry.record.id === url.searchParams.get("id") &&
      entry.record.kind === url.searchParams.get("kind"),
  );
  return Response.json({
    runtime: 2,
    contentSchemaVersion: 1 as const,
    inventoryVersion: inventory.version,
    ...(record
      ? {
          visible: true,
          publicationId: record.publicationId,
          sourceSha256: record.sourceSha256,
        }
      : {}),
  });
};

beforeAll(async () => {
  await env.CONTENT_DB.batch(
    [
      ...DIRECT_PUBLICATION_SCHEMA_SQL,
      ...DIRECT_PUBLICATION_CONTRACT_MIGRATION_SQL,
    ].map((sql) => env.CONTENT_DB.prepare(sql)),
  );
  // Explicit active CMS baseline from the sample records.
  for (const { record, source: text } of sampleRecords()) {
    const inventory = await getPublishedInventory(env.CONTENT_DB);
    await publishDirect(env.CONTENT_DB, {
      contentSchemaVersion: 1,
      record,
      source: text,
      revision: 1,
      operationId: `git-seed.${record.kind}.${record.id}`,
      expectedPublicationId: null,
      expectedInventoryVersion: inventory.version,
      publishedAt: "2026-09-20T00:00:00Z",
    });
  }
});

async function fixture(text = source, record: EditorialRecord = freshRecord()) {
  const store = env.DIRECT_EDITORIAL.getByName(crypto.randomUUID());
  expect((await store.save(save(record, text))).ok).toBe(true);
  const input = await directInput(record, text);
  let now = Date.now();
  const acknowledged: string[] = [];
  const advance = async (
    override: Partial<DirectPublisherDependencies> = {},
  ) => {
    now += 6000;
    await runInDurableObject(store, async (instance, state) => {
      const engine = new DirectPublisher(state.storage, {
        db: env.CONTENT_DB,
        media: env.CONTENT_MEDIA,
        readDraft: () => null,
        readMedia: (id) => (instance as EditorialDraftStore).readMedia(id),
        acknowledge: (receipt) => {
          acknowledged.push(receipt.publicationId);
        },
        transport: publicTransport,
        now: () => now,
        ...override,
      });
      await engine.alarm();
    });
  };
  return {
    store,
    record,
    input,
    advance,
    acknowledged,
    elapse: (ms: number) => {
      now += ms;
    },
  };
}

describe("direct publication with real local D1, R2 and SQLite Durable Objects", () => {
  it("validates complete candidates against the published inventory", async () => {
    expect(sampleRecords().some((entry) => entry.record.id === "home")).toBe(
      true,
    );
    const candidate = await validatePublishedCandidate(
      env.CONTENT_DB,
      freshRecord(),
      source,
    );
    expect(candidate.valid).toBe(true);
    expect(candidate.baseline.publicationId).toBeNull();
  });
  it("proves D1 CAS, atomic pointer/inventory updates, immutable receipts and replay", async () => {
    const record = freshRecord();
    const inventory = await getPublishedInventory(env.CONTENT_DB);
    const input = {
      contentSchemaVersion: 1 as const,
      record,
      source,
      revision: 1,
      operationId: crypto.randomUUID(),
      expectedPublicationId: null,
      expectedInventoryVersion: inventory.version,
      publishedAt: new Date().toISOString(),
    };
    expect((await publishDirect(env.CONTENT_DB, input)).status).toBe(
      "published",
    );
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(
      inventory.version + 1,
    );
    expect((await publishDirect(env.CONTENT_DB, input)).status).toBe(
      "replayed",
    );
    expect(
      (
        await publishDirect(env.CONTENT_DB, {
          ...input,
          source: source + "changed",
        })
      ).status,
    ).toBe("idempotency_conflict");
    const stale = {
      ...input,
      operationId: crypto.randomUUID(),
      expectedInventoryVersion: inventory.version + 1,
    };
    expect((await publishDirect(env.CONTENT_DB, stale)).status).toBe(
      "conflict",
    );
    expect(
      await getDirectReceipt(env.CONTENT_DB, stale.operationId),
    ).toBeNull();
    expect((await getPublished(env.CONTENT_DB, record))?.publicationId).toBe(
      input.operationId,
    );
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(
      inventory.version + 1,
    );
    await expect(
      env.CONTENT_DB.prepare(
        "UPDATE editorial_published_revisions SET source='changed' WHERE publication_id=?",
      )
        .bind(input.operationId)
        .run(),
    ).rejects.toThrow();
  });
  it("persists exact approval, survives eviction, activates then verifies without Git", async () => {
    const f = await fixture();
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    await runInDurableObject(f.store, async (_instance, state) => {
      expect(await state.storage.getAlarm()).not.toBeNull();
    });
    await evictDurableObject(f.store);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "commit",
    );
    await f.advance();
    const activated = await f.store.latestDirectPublication(f.record);
    expect(activated?.phase).toBe("verify");
    expect(activated?.publicationId).toBe(f.input.operationId);
    expect(activated?.verifiedAt).toBeNull();
    expect(JSON.stringify(activated)).not.toContain("Synthetic body");
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
    expect(
      (await f.store.latestDirectPublication(f.record))?.verifiedAt,
    ).toBeGreaterThan(0);
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    expect((await getPublished(env.CONTENT_DB, f.record))?.publicationId).toBe(
      f.input.operationId,
    );
  });
  it("requires an exact revision/hash and retains cancelled identities while allowing a new intent", async () => {
    const f = await fixture();
    expect(
      await f.store.startDirectPublication({
        ...f.input,
        reviewedSourceSha256: "0".repeat(64),
      }),
    ).toEqual({ ok: false, code: "revision_conflict" });
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    const initial = (await f.store.latestDirectPublication(f.record))!;
    expect(
      await f.store.cancelDirectPublication(
        f.record,
        initial.id,
        initial.version + 1,
      ),
    ).toEqual({ ok: false, code: "publication_conflict" });
    expect(
      await f.store.cancelDirectPublication(
        f.record,
        initial.id,
        initial.version,
      ),
    ).toEqual({ ok: true });
    expect(await f.store.startDirectPublication(f.input)).toMatchObject({
      ok: true,
      publication: { phase: "cancelled" },
    });
    expect(
      await f.store.startDirectPublication({
        ...f.input,
        reviewedSourceSha256: "0".repeat(64),
      }),
    ).toEqual({ ok: false, code: "idempotency_key_reused" });
    const next = await f.store.startDirectPublication({
      ...f.input,
      operationId: crypto.randomUUID(),
    });
    expect(next).toMatchObject({
      ok: true,
      publication: { phase: "validate" },
    });
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
  });
  it("reconciles an activation that succeeded before its response was lost", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    let lost = false;
    const db: PublicationDatabase = {
      prepare: (sql) => env.CONTENT_DB.prepare(sql),
      batch: async <T>(statements: PublicationStatement[]) => {
        const result = await env.CONTENT_DB.batch<T>(
          statements as D1PreparedStatement[],
        );
        if (!lost && statements.length === 4) {
          lost = true;
          throw new Error("lost_response");
        }
        return result;
      },
    };
    await f.advance({ db });
    expect(lost).toBe(true);
    const version = (await getPublishedInventory(env.CONTENT_DB)).version;
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "commit",
    );
    await f.advance({
      transport: async () => {
        throw new Error("reader_down");
      },
    });
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "verify",
    );
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(version);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
  it("refuses to delete a draft that is still on its way to the website", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await runInDurableObject(f.store, async (instance) => {
      await expect(
        instance.discard(f.record, f.input.expectedRevision),
      ).rejects.toThrow("publication_in_progress");
    });
    expect((await f.store.get(f.record))?.discardedAt).toBeNull();
    const job = (await f.store.latestDirectPublication(f.record))!;
    await f.store.cancelDirectPublication(f.record, job.id, job.version);
    expect(
      (await f.store.discard(f.record, f.input.expectedRevision)).discardedAt,
    ).not.toBeNull();
  });
  it("fails closed before activation when the public reader is old or unavailable", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance({ transport: async () => Response.json({ runtime: 0 }) });
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "public_reader_not_ready",
    );
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
    const blocked = (await f.store.latestDirectPublication(f.record))!;
    expect(
      await f.store.retryDirectPublication(
        f.record,
        blocked.id,
        blocked.version,
      ),
    ).toEqual({ ok: true });
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
  it("keeps an old activation superseded without reactivating it", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance();
    const version = (await getPublishedInventory(env.CONTENT_DB)).version;
    const replacement = {
      contentSchemaVersion: 1 as const,
      record: f.record,
      source: source + "newer",
      revision: 2,
      operationId: crypto.randomUUID(),
      expectedPublicationId: f.input.operationId,
      expectedInventoryVersion: version,
      publishedAt: new Date().toISOString(),
    };
    expect((await publishDirect(env.CONTENT_DB, replacement)).status).toBe(
      "published",
    );
    await f.advance();
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "live",
      superseded: true,
      verifiedAt: null,
    });
    expect((await getPublished(env.CONTENT_DB, f.record))?.publicationId).toBe(
      replacement.operationId,
    );
  });
  it("refuses a publication that would change visibility", async () => {
    const hidden = await fixture(
      source.replace("status: published", "status: draft"),
    );
    expect(await hidden.store.startDirectPublication(hidden.input)).toEqual({
      ok: false,
      code: "unsupported_visibility_change",
    });
  });
  it("does not claim verified live when the metadata endpoint succeeds but a page fails or serves an old version", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance();
    await f.advance({
      transport: async (url, init) =>
        new URL(String(url)).pathname.startsWith("/writing/")
          ? new Response("unavailable", { status: 503 })
          : publicTransport(url, init),
    });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "verify",
      verifiedAt: null,
    });
    await f.advance({
      transport: async (url, init) =>
        new URL(String(url)).pathname === "/feed.xml"
          ? new Response("old", { headers: { "X-Content-Version": "0" } })
          : publicTransport(url, init),
    });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "verify",
      verifiedAt: null,
    });
    // A current version header over a body validated for an older inventory.
    f.elapse(15_000);
    await f.advance({
      transport: async (url, init) => {
        if (new URL(String(url)).pathname !== "/writing") {
          return publicTransport(url, init);
        }
        const version = (await getPublishedInventory(env.CONTENT_DB)).version;
        return new Response("old copy", {
          headers: {
            "X-Content-Version": String(version),
            ETag: `"cms1-v${version - 1}-0123456789abcdef01234567"`,
          },
        });
      },
    });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "verify",
      verifiedAt: null,
    });
    f.elapse(15_000);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
  it("preserves newer private edits when the real DO reconciles an activation", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    const next = source + "More private writing";
    await f.store.save(save(f.record, next, 1));
    const version = (await getPublishedInventory(env.CONTENT_DB)).version;
    await publishDirect(env.CONTENT_DB, {
      contentSchemaVersion: 1 as const,
      record: f.record,
      source,
      revision: 1,
      operationId: f.input.operationId,
      expectedPublicationId: null,
      expectedInventoryVersion: version,
      publishedAt: new Date().toISOString(),
    });
    // Reset only the synthetic clock's scheduled wake so the real adapter can
    // reconcile immediately; public verification is the following alarm.
    // The wake is far in the future so only runDurableObjectAlarm runs it. A
    // near one lets workerd fire it on its own first: the manual run then
    // finds no alarm, and the reads below race the real alarm mid-flight.
    await runInDurableObject(f.store, async (_instance, state) => {
      state.storage.sql.exec("UPDATE direct_publication_intents SET dueAt=0");
      await state.storage.setAlarm(Date.now() + 60 * 60_000);
    });
    expect(await runDurableObjectAlarm(f.store)).toBe(true);
    const draft = (await f.store.get(f.record))!;
    expect(draft.source).toBe(next);
    expect(draft.revision).toBe(2);
    expect(draft.baseSourceSha256).toBe(hash(source));
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "verify",
    );
  });
  it("blocks changed public baselines and does not activate a colliding candidate", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    const version = (await getPublishedInventory(env.CONTENT_DB)).version;
    await publishDirect(env.CONTENT_DB, {
      contentSchemaVersion: 1 as const,
      record: f.record,
      source: source + "external",
      revision: 1,
      operationId: crypto.randomUUID(),
      expectedPublicationId: null,
      expectedInventoryVersion: version,
      publishedAt: new Date().toISOString(),
    });
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "publication_base_changed",
    );
    const existing = sampleRecords().find(
      (entry) =>
        entry.record.kind === "writing" &&
        (parseEditorialSource(entry.source).data as { status: string })
          .status === "published",
    )!;
    const data = parseEditorialSource(existing.source).data as {
      slug?: string;
    };
    const collision = await fixture(
      setEditorialField(source, ["slug"], data.slug ?? existing.record.id),
    );
    const beforeCollision = (await getPublishedInventory(env.CONTENT_DB))
      .version;
    const refused = await collision.store.startDirectPublication(
      collision.input,
    );
    expect(refused).toMatchObject({ ok: false, code: "invalid_snapshot" });
    expect(refused).toMatchObject({
      issues: expect.arrayContaining([
        { record: collision.record, field: "slug", code: "duplicate_slug" },
      ]),
    });
    expect(
      await collision.store.latestDirectPublication(collision.record),
    ).toBeNull();
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(
      beforeCollision,
    );
    expect(await getPublished(env.CONTENT_DB, collision.record)).toBeNull();
  });
  it("changes a published address only when the old one forwards", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance();
    await f.advance();
    const next = setEditorialField(source, ["slug"], "replacement-route");
    await f.store.save(save(f.record, next, 1));
    const base = await readPublishedBase(env.CONTENT_DB, f.record);
    const operationId = crypto.randomUUID();
    expect(
      await f.store.startDirectPublication({
        ...f.input,
        operationId,
        expectedRevision: 2,
        reviewedSourceSha256: hash(next),
        expectedPublicationId: base.publicationId,
        expectedBaselineSha256: base.sourceSha256,
      }),
    ).toEqual({
      ok: false,
      code: "unsupported_slug_change",
      issues: [
        { record: f.record, field: "slug", code: "unsupported_slug_change" },
      ],
    });
    expect(
      await f.store.directPublicationStatus(f.record, operationId),
    ).toBeNull();
    expect((await getPublished(env.CONTENT_DB, f.record))?.publicationId).toBe(
      base.publicationId,
    );
    expect((await f.store.get(f.record))?.source).toBe(next);
    const forwarding = setEditorialField(
      next,
      ["former_slugs"],
      [
        (parseEditorialSource(source).data as { slug?: string }).slug ??
          f.record.id,
      ],
    );
    await f.store.save(save(f.record, forwarding, 2));
    expect(
      await f.store.startDirectPublication({
        ...f.input,
        operationId: crypto.randomUUID(),
        expectedRevision: 3,
        reviewedSourceSha256: hash(forwarding),
        expectedPublicationId: base.publicationId,
        expectedBaselineSha256: base.sourceSha256,
      }),
    ).toMatchObject({ ok: true });
  });
  it("keeps every earlier address forwarding, not only the last", async () => {
    const moved = setEditorialField(source, ["former_slugs"], ["first-route"]);
    const f = await fixture(moved);
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance();
    await f.advance();
    const base = await readPublishedBase(env.CONTENT_DB, f.record);
    const last =
      (parseEditorialSource(source).data as { slug?: string }).slug ??
      f.record.id;
    const publish = async (former: string[], revision: number) => {
      const next = setEditorialField(
        setEditorialField(source, ["slug"], "third-route"),
        ["former_slugs"],
        former,
      );
      await f.store.save(save(f.record, next, revision));
      return f.store.startDirectPublication({
        ...f.input,
        operationId: crypto.randomUUID(),
        expectedRevision: revision + 1,
        reviewedSourceSha256: hash(next),
        expectedPublicationId: base.publicationId,
        expectedBaselineSha256: base.sourceSha256,
      });
    };
    expect(await publish([last], 1)).toMatchObject({
      code: "unsupported_slug_change",
    });
    expect(await publish(["first-route", last], 2)).toMatchObject({ ok: true });
  });
  it("retains an incomplete private draft while refusing publication with exact fields", async () => {
    const text = setEditorialField(source, ["summary"], "");
    const f = await fixture(text);
    const before = (await getPublishedInventory(env.CONTENT_DB)).version;
    expect(await f.store.startDirectPublication(f.input)).toMatchObject({
      ok: false,
      code: "invalid_source",
      issues: expect.arrayContaining([
        { record: f.record, field: "summary", code: "invalid_field" },
      ]),
    });
    expect(await f.store.latestDirectPublication(f.record)).toBeNull();
    expect(await f.store.get(f.record)).toMatchObject({
      source: text,
      revision: 1,
    });
    expect(await f.store.history(f.record)).toHaveLength(1);
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(before);
  });
  it("fails safely before intent creation when preflight storage is unavailable", async () => {
    const f = await fixture();
    const draft = await f.store.get(f.record);
    await runInDurableObject(f.store, async (_instance, state) => {
      const engine = new DirectPublisher(state.storage, {
        db: env.CONTENT_DB,
        media: env.CONTENT_MEDIA,
        readDraft: () => draft,
        readMedia: async () => null,
        acknowledge: () => {},
        validateCandidate: async () => {
          throw new Error("private provider error");
        },
      });
      expect(await engine.start(f.input)).toEqual({
        ok: false,
        code: "preflight_unavailable",
      });
      expect(await state.storage.getAlarm()).toBeNull();
    });
    expect(await f.store.latestDirectPublication(f.record)).toBeNull();
    expect((await f.store.get(f.record))?.source).toBe(source);
  });
  it.each(["storage_failure", "invalid_snapshot"] as const)(
    "returns a concurrent accepted replay instead of a late %s refusal",
    async (failure) => {
      const f = await fixture();
      const draft = await f.store.get(f.record);
      const candidate = await validatePublishedCandidate(
        env.CONTENT_DB,
        f.record,
        source,
      );
      await runInDurableObject(f.store, async (_instance, state) => {
        let release!: () => void;
        const waiting = new Promise<void>((resolve) => {
          release = resolve;
        });
        let calls = 0;
        const engine = new DirectPublisher(state.storage, {
          db: env.CONTENT_DB,
          media: env.CONTENT_MEDIA,
          readDraft: () => draft,
          readMedia: async () => null,
          acknowledge: () => {},
          validateCandidate: async () => {
            if (++calls === 1) {
              await waiting;
              if (failure === "storage_failure")
                throw new Error("synthetic storage unavailable");
              return {
                ...candidate,
                valid: false,
                issues: [
                  { record: f.record, field: "slug", code: "duplicate_slug" },
                ],
              };
            }
            return candidate;
          },
        });
        const pending = engine.start(f.input);
        const accepted = await engine.start(f.input);
        expect(accepted.ok).toBe(true);
        release();
        const replay = await pending;
        expect(replay).toEqual(accepted);
        expect(
          state.storage.sql
            .exec<{ count: number }>(
              "SELECT COUNT(*) AS count FROM direct_publication_intents",
            )
            .one().count,
        ).toBe(1);
        await state.storage.setAlarm(Date.now() + 60 * 60_000);
      });
      expect((await f.store.latestDirectPublication(f.record))?.id).toBe(
        f.input.operationId,
      );
      expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
    },
  );
  it("persists specific late inventory errors through eviction and retry revalidation", async () => {
    const f = await fixture();
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    await quiet(f.store);
    const otherRecord = freshRecord();
    const inventory = await getPublishedInventory(env.CONTENT_DB);
    await publishDirect(env.CONTENT_DB, {
      contentSchemaVersion: 1,
      record: otherRecord,
      source: setEditorialField(source, ["slug"], f.record.id),
      revision: 1,
      operationId: crypto.randomUUID(),
      expectedPublicationId: null,
      expectedInventoryVersion: inventory.version,
      publishedAt: new Date().toISOString(),
    });
    await f.advance();
    await quiet(f.store);
    const blocked = (await f.store.latestDirectPublication(f.record))!;
    const issue = { record: f.record, field: "slug", code: "duplicate_slug" };
    expect(blocked).toMatchObject({
      blocked: "invalid_snapshot",
      issues: expect.arrayContaining([issue]),
    });
    await evictDurableObject(f.store);
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      issues: blocked.issues,
    });
    expect(
      await f.store.retryDirectPublication(
        f.record,
        blocked.id,
        blocked.version,
      ),
    ).toEqual({ ok: true });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      blocked: null,
      issues: [],
    });
    await quiet(f.store);
    await f.advance();
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      blocked: "invalid_snapshot",
      issues: expect.arrayContaining([issue]),
    });
    const reblocked = (await f.store.latestDirectPublication(f.record))!;
    expect(
      await f.store.cancelDirectPublication(
        f.record,
        reblocked.id,
        reblocked.version,
      ),
    ).toEqual({ ok: true });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "cancelled",
      blocked: null,
      issues: [],
    });
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
    expect((await f.store.get(f.record))?.source).toBe(source);
  });
  it("stages immutable private media and verifies copied bytes before activation", async () => {
    const f = await fixture();
    const bytes = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const media = await f.store.saveMedia(bytes);
    expect(media.ok).toBe(true);
    if (!media.ok) throw new Error("fixture");
    const text =
      source + `![Synthetic pixel](/images/editorial/${media.media.id})`;
    await f.store.save(save(f.record, text, 1));
    await f.store.startDirectPublication({
      ...f.input,
      expectedRevision: 2,
      reviewedSourceSha256: hash(text),
    });
    await f.advance();
    const copied = await env.CONTENT_MEDIA.get(media.media.id);
    expect(copied).not.toBeNull();
    expect(new Uint8Array(await copied!.arrayBuffer())).toEqual(bytes);
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
  it("a missing or failed media copy cannot activate and does not block another record", async () => {
    const missingId = "a".repeat(64) + ".png";
    const f = await fixture(
      source + `![missing](/images/editorial/${missingId})`,
    );
    await f.store.startDirectPublication(f.input);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "publication_image_missing",
    );
    const other = freshRecord();
    await f.store.save(save(other));
    const next = await directInput(other);
    expect((await f.store.startDirectPublication(next)).ok).toBe(true);
    await f.advance();
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(other))?.phase).toBe("live");
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
    const failed = await fixture(
      source + `![copy](/images/editorial/${missingId})`,
    );
    await failed.store.startDirectPublication(failed.input);
    await failed.advance({
      readMedia: async () => {
        throw new Error("private_storage_unavailable");
      },
    });
    expect(
      (await failed.store.latestDirectPublication(failed.record))?.phase,
    ).toBe("validate");
    expect(await getPublished(env.CONTENT_DB, failed.record)).toBeNull();
  });
  it("stops preparation and verification retries at their windows and preserves explicit retry identity", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    f.elapse(31 * 60_000);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "publication_retry_required",
    );
    const status = (await f.store.latestDirectPublication(f.record))!;
    // Exercise engine clock for deterministic retry expiry without changing real clocks.
    await runInDurableObject(f.store, async (_instance, state) => {
      const engine = new DirectPublisher(state.storage, {
        db: env.CONTENT_DB,
        media: env.CONTENT_MEDIA,
        readDraft: () => null,
        readMedia: async () => null,
        acknowledge: () => {},
        now: () => Date.now() + 32 * 60_000,
      });
      expect(await engine.retry(f.record, status.id, status.version)).toBe(
        true,
      );
    });
    f.elapse(2 * 60_000);
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "verify",
    );
    f.elapse(25 * 60 * 60_000);
    await f.advance({
      transport: async () => new Response(null, { status: 503 }),
    });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "verify",
      blocked: "verification_incomplete",
    });
    expect((await getPublished(env.CONTENT_DB, f.record))?.publicationId).toBe(
      f.input.operationId,
    );
  });
  it("rolls back every D1 effect when a later batch statement fails", async () => {
    const record = freshRecord();
    const operationId = crypto.randomUUID();
    const version = (await getPublishedInventory(env.CONTENT_DB)).version;
    await env.CONTENT_DB.prepare(
      "CREATE TRIGGER isolated_activation_fault BEFORE UPDATE ON editorial_published_inventory BEGIN SELECT RAISE(ABORT, 'synthetic interruption'); END",
    ).run();
    try {
      await expect(
        publishDirect(env.CONTENT_DB, {
          contentSchemaVersion: 1,
          record,
          source,
          revision: 1,
          operationId,
          expectedPublicationId: null,
          expectedInventoryVersion: version,
          publishedAt: new Date().toISOString(),
        }),
      ).rejects.toThrow();
      expect(await getDirectReceipt(env.CONTENT_DB, operationId)).toBeNull();
      expect(await getPublished(env.CONTENT_DB, record)).toBeNull();
      expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(
        version,
      );
    } finally {
      await env.CONTENT_DB.prepare(
        "DROP TRIGGER isolated_activation_fault",
      ).run();
    }
  });
  it("keeps a durable wake when the publication database binding is temporarily absent", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await runInDurableObject(f.store, async (instance, state) => {
      const owner = instance as unknown as {
        env: Record<string, unknown>;
        alarm(): Promise<void>;
      };
      const original = owner.env;
      owner.env = { ...original, CONTENT_DB: undefined };
      try {
        await state.storage.deleteAlarm();
        await owner.alarm();
        expect(await state.storage.getAlarm()).toBeGreaterThan(Date.now());
        expect(
          (await DirectPublisher.readStatus(state.storage, f.record))?.attempts,
        ).toBe(0);
      } finally {
        owner.env = original;
      }
    });
    await f.advance();
    await f.advance();
    await f.advance();
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      id: f.input.operationId,
      phase: "live",
    });
    const receipt = await getDirectReceipt(env.CONTENT_DB, f.input.operationId);
    expect(receipt?.publicationId).toBe(f.input.operationId);
  });
  it("publishing off without R2 retains readable status and keeps accepted work waiting", async () => {
    const store = env.DISABLED_EDITORIAL.getByName(crypto.randomUUID());
    const record = freshRecord();
    await store.save(save(record));
    const input = await directInput(record);
    expect(await store.startDirectPublication(input)).toEqual({
      ok: false,
      code: "publisher_not_configured",
    });
    await runInDurableObject(store, async (instance, state) => {
      const draft = await (instance as EditorialDraftStore).get(record);
      const engine = new DirectPublisher(state.storage, {
        db: env.CONTENT_DB,
        media: env.CONTENT_MEDIA,
        readDraft: () => draft,
        readMedia: async () => null,
        acknowledge: () => {},
      });
      expect((await engine.start(input)).ok).toBe(true);
    });
    await runDurableObjectAlarm(store);
    expect(await store.latestDirectPublication(record)).toMatchObject({
      phase: "validate",
      blocked: "publishing_disabled",
      publicationId: null,
    });
    expect(await getPublished(env.CONTENT_DB, record)).toBeNull();
    await runInDurableObject(store, async (_instance, state) => {
      expect(await state.storage.getAlarm()).toBeGreaterThan(Date.now());
    });
    const status = (await store.latestDirectPublication(record))!;
    expect(
      await store.retryDirectPublication(record, status.id, status.version),
    ).toEqual({ ok: false, code: "publisher_not_configured" });
  });
  it("a corrupt copied object blocks activation and retry retains its original approval", async () => {
    const f = await fixture();
    const bytes = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const saved = await f.store.saveMedia(bytes);
    if (!saved.ok) throw new Error("fixture");
    const text = source + `![pixel](/images/editorial/${saved.media.id})`;
    await f.store.save(save(f.record, text, 1));
    const input = {
      ...f.input,
      expectedRevision: 2,
      reviewedSourceSha256: hash(text),
    };
    await f.store.startDirectPublication(input);
    await f.advance({
      media: {
        put: env.CONTENT_MEDIA.put.bind(env.CONTENT_MEDIA),
        get: (async () => null) as R2Bucket["get"],
      },
    });
    const blocked = (await f.store.latestDirectPublication(f.record))!;
    expect(blocked.blocked).toBe("publication_image_copy_failed");
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
    expect(
      await f.store.retryDirectPublication(
        f.record,
        input.operationId,
        blocked.version,
      ),
    ).toEqual({ ok: true });
    await f.advance();
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
    expect((await getPublished(env.CONTENT_DB, f.record))?.sourceSha256).toBe(
      input.reviewedSourceSha256,
    );
  });
  it("returns the existing held intent rather than hiding it behind a permanently waiting new one", async () => {
    const f = await fixture(
      source + `![missing](/images/editorial/${"e".repeat(64)}.png)`,
    );
    await f.store.startDirectPublication(f.input);
    await f.advance();
    const held = (await f.store.latestDirectPublication(f.record))!;
    expect(held.blocked).toBe("publication_image_missing");
    await f.store.save(save(f.record, source, 1));
    const next = {
      ...f.input,
      expectedRevision: 2,
      reviewedSourceSha256: hash(source),
      operationId: crypto.randomUUID(),
    };
    expect(await f.store.startDirectPublication(next)).toMatchObject({
      ok: false,
      code: "publication_in_progress",
      publication: { id: held.id, blocked: held.blocked, canCancel: true },
    });
    expect((await f.store.latestDirectPublication(f.record))?.id).toBe(held.id);
    expect(
      await f.store.directPublicationStatus(f.record, next.operationId),
    ).toBeNull();
    await f.store.cancelDirectPublication(f.record, held.id, held.version);
    expect((await f.store.startDirectPublication(next)).ok).toBe(true);
    await f.advance();
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
  it("refuses runtime 1 even when the schema and inventory are current", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance({
      transport: async (url, init) => {
        const response = await publicTransport(url, init);
        return Response.json({
          ...((await response.json()) as Record<string, unknown>),
          runtime: 1,
        });
      },
    });
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "public_reader_not_ready",
    );
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
  });
  it("publishes a saved draft of a record the content store no longer holds", async () => {
    const record: EditorialRecord = {
      kind: "writing",
      id: "awareness-is-alpha",
    };
    const seed = sampleRecords().find(
      (entry) =>
        entry.record.kind === record.kind && entry.record.id === record.id,
    )!;
    // Disposable local fixture only.
    await env.CONTENT_DB.prepare(
      "DELETE FROM editorial_published_active WHERE record_kind = ? AND record_id = ?",
    )
      .bind(record.kind, record.id)
      .run();
    const f = await fixture(seed.source, record);
    const baseline = await readPublishedBase(env.CONTENT_DB, record);
    expect(baseline.publicationId).toBeNull();
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    await f.advance();
    await f.advance();
    await f.advance();
    expect((await f.store.latestDirectPublication(record))?.phase).toBe("live");
    expect((await getPublished(env.CONTENT_DB, record))?.source).toBe(
      seed.source,
    );
  });
  it("revalidates a resumed commit intent before activating frozen source", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "commit",
    );
    await evictDurableObject(f.store);
    let checked = false;
    await f.advance({
      validateCandidate: async (...args) => {
        checked = true;
        return {
          ...(await validatePublishedCandidate(...args)),
          valid: false,
          issues: [
            { record: f.record, field: "", code: "required_page_missing" },
          ],
        };
      },
    });
    expect(checked).toBe(true);
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "invalid_snapshot",
    );
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
  });
  it("does not resume a held runtime-1 intent without explicit retry", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance({
      transport: async () =>
        Response.json({
          runtime: 1,
          contentSchemaVersion: 1,
          inventoryVersion: (await getPublishedInventory(env.CONTENT_DB))
            .version,
        }),
    });
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "public_reader_not_ready",
    );
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
  });
  it("validates empty CMS without using bundled pages as dependencies", async () => {
    const empty: PublicationDatabase = {
      prepare: (sql) => env.CONTENT_DB.prepare(sql),
      batch: async <T>() => [
        { success: true, results: [{ version: 0 }] as T[] },
        { success: true, results: [] as T[] },
      ],
    };
    const candidate = await validatePublishedCandidate(
      empty,
      freshRecord(),
      source,
    );
    expect(candidate.valid).toBe(false);
    expect(
      candidate.issues.filter(
        (issue) => issue.code === "required_page_missing",
      ),
    ).toHaveLength(4);
  });
  it("rejects homepage references to unactivated seed writing in partial CMS", async () => {
    const inventory = await getPublishedInventory(env.CONTENT_DB);
    const pageRows = inventory.publications
      .filter((entry) => entry.record.kind === "page")
      .map((entry) => ({
        content_schema_version: entry.contentSchemaVersion,
        publication_id: entry.publicationId,
        record_kind: entry.record.kind,
        record_id: entry.record.id,
        source: entry.source,
        revision: entry.revision,
        source_sha256: entry.sourceSha256,
        published_at: entry.publishedAt,
        active_record_kind: entry.record.kind,
        active_record_id: entry.record.id,
      }));
    const partial: PublicationDatabase = {
      prepare: (sql) => env.CONTENT_DB.prepare(sql),
      batch: async <T>() => [
        { success: true, results: [{ version: inventory.version }] as T[] },
        { success: true, results: pageRows as T[] },
      ],
    };
    const candidate = await validatePublishedCandidate(
      partial,
      freshRecord(),
      source,
    );
    expect(candidate.valid).toBe(false);
    expect(
      candidate.issues.some(
        (issue) => issue.code === "featured_writing_unavailable",
      ),
    ).toBe(true);
  });
  it("ignores bundled seed digests when the CMS-only reader is ready", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance({
      transport: async (url, init) => {
        const response = await publicTransport(url, init);
        return Response.json({
          ...((await response.json()) as Record<string, unknown>),
          bundledSourceSha256: "0".repeat(64),
        });
      },
    });
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "verify",
    );
  });
  it("honors the kill switch before activation while keeping durable wake and receipt reconciliation", async () => {
    const f = await fixture();
    await f.store.startDirectPublication(f.input);
    await f.advance();
    await f.advance({ canActivate: () => false });
    expect((await f.store.latestDirectPublication(f.record))?.blocked).toBe(
      "publishing_disabled",
    );
    expect(await getPublished(env.CONTENT_DB, f.record)).toBeNull();
    await runInDurableObject(f.store, async (_instance, state) =>
      expect(await state.storage.getAlarm()).not.toBeNull(),
    );
    f.elapse(61_000);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "verify",
    );
    await f.advance({ canActivate: () => false });
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
  it("requires public image delivery and correct bytes before claiming verified live", async () => {
    const f = await fixture();
    const bytes = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const media = await f.store.saveMedia(bytes);
    if (!media.ok) throw new Error("fixture");
    const text =
      source + `![visible pixel](/images/editorial/${media.media.id})`;
    await f.store.save(save(f.record, text, 1));
    await f.store.startDirectPublication({
      ...f.input,
      expectedRevision: 2,
      reviewedSourceSha256: hash(text),
    });
    await f.advance();
    await f.advance();
    await f.advance({
      transport: (url, init) =>
        new URL(String(url)).pathname.startsWith("/images/")
          ? Promise.resolve(new Response(null, { status: 403 }))
          : publicTransport(url, init),
    });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "verify",
      verifiedAt: null,
    });
    await f.advance({
      transport: (url, init) =>
        new URL(String(url)).pathname.startsWith("/images/")
          ? Promise.resolve(new Response("wrong bytes"))
          : publicTransport(url, init),
    });
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "verify",
      verifiedAt: null,
    });
    f.elapse(15_000);
    await f.advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "live",
    );
  });
});

it("publishes a CMS-only project with structured sections through the durable engine", async () => {
  const record: EditorialRecord = {
    kind: "work",
    id: `project-${crypto.randomUUID()}`,
  };
  let text = setEditorialField(
    newProjectSource(record.id, "Synthetic CMS project"),
    ["public_state"],
    "listed",
  );
  text = setEditorialField(text, ["card_copy"], "Synthetic summary.");
  text = setEditorialField(
    text,
    ["story"],
    [{ title: "Origin", paragraphs: ["Synthetic project story."] }],
  );
  expect(
    sampleRecords().some(
      (entry) =>
        entry.record.kind === record.kind && entry.record.id === record.id,
    ),
  ).toBe(false);
  const f = await fixture(text, record);
  expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
  await evictDurableObject(f.store);
  await f.advance();
  await f.advance();
  const activated = await f.store.latestDirectPublication(record);
  expect(activated?.phase).toBe("verify");
  expect(activated?.verifiedAt).toBeNull();
  expect((await getPublished(env.CONTENT_DB, record))?.source).toBe(text);
  await f.advance();
  expect((await f.store.latestDirectPublication(record))?.phase).toBe("live");
});

/** A reader shaped like www over the same local D1: detail routes
 * 404 unless visible, and discovery names only visible routes. */
const readerTransport: typeof fetch = async (input) => {
  const url = new URL(String(input));
  expect(url.origin).toBe("https://anipotts.com");
  const inventory = await getPublishedInventory(env.CONTENT_DB);
  const headers = { "X-Content-Version": String(inventory.version) };
  const slugOf = (entry: (typeof inventory.publications)[number]) =>
    String(
      (parseEditorialSource(entry.source).data as { slug?: string }).slug ??
        entry.record.id,
    );
  const visible = inventory.publications.filter((entry) =>
    sourceIsPublic(entry.record, entry.source),
  );
  if (url.pathname === "/api/content-version") {
    const record = inventory.publications.find(
      (entry) =>
        entry.record.id === url.searchParams.get("id") &&
        entry.record.kind === url.searchParams.get("kind"),
    );
    const shown = record && visible.includes(record);
    return Response.json(
      {
        runtime: 2,
        contentSchemaVersion: 1 as const,
        inventoryVersion: inventory.version,
        ...(url.searchParams.has("kind")
          ? shown
            ? {
                visible: true,
                publicationId: record.publicationId,
                sourceSha256: record.sourceSha256,
              }
            : { visible: false }
          : {}),
      },
      { headers },
    );
  }
  const detail = /^\/(writing|work)\/([^/]+)$/u.exec(url.pathname);
  if (detail) {
    const kind = detail[1] === "work" ? "work" : "writing";
    const shown = visible.some(
      (entry) => entry.record.kind === kind && slugOf(entry) === detail[2],
    );
    return new Response(shown ? "detail" : "Not found", {
      status: shown ? 200 : 404,
      headers,
    });
  }
  const names = visible
    .map((entry) =>
      entry.record.kind === "page"
        ? ""
        : `/${entry.record.kind}/${slugOf(entry)} "slug":"${slugOf(entry)}"`,
    )
    .join("\n");
  return new Response(`listing\n${names}`, { headers });
};

/** Only the test drives these engines. The object's own alarm would run the
 * production dependencies, including the network, between steps. */
const quiet = (store: DurableObjectStub<EditorialDraftStore>) =>
  runInDurableObject(store, async (_instance, state) => {
    await state.storage.deleteAlarm();
  });

const unpublishInput = async (
  record: UnpublishableRecord,
  revision = 1,
): Promise<StartDirectPublication> => {
  const base = await readPublishedBase(env.CONTENT_DB, record);
  return {
    record,
    operationId: crypto.randomUUID(),
    expectedRevision: revision,
    reviewedSourceSha256: hash(unpublishedSource(record, base.source)),
    expectedPublicationId: base.publicationId,
    expectedBaselineSha256: base.sourceSha256,
    action: "unpublish",
    baselineSource: base.source,
  };
};

describe("unpublish and publish again through the reviewed direct operation", () => {
  it("keeps an unpublished article hidden through draft preview, discard and restore until explicit republication", async () => {
    const f = await fixture();
    const advance = async () => {
      await f.advance({ transport: readerTransport });
      await quiet(f.store);
    };
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    await quiet(f.store);
    await advance();
    await advance();
    await advance();
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "live",
      action: "publish",
    });
    const published = (await getPublishedInventory(env.CONTENT_DB)).version;

    const hide = await unpublishInput(f.record as UnpublishableRecord);
    const started = await f.store.startDirectPublication(hide);
    await quiet(f.store);
    expect(started).toMatchObject({
      ok: true,
      publication: { action: "unpublish", phase: "validate" },
    });
    // The intent is the public source with visibility off, never the draft.
    expect(JSON.stringify(started)).not.toContain("Synthetic body");
    await advance();
    await advance();
    expect((await f.store.latestDirectPublication(f.record))?.phase).toBe(
      "verify",
    );
    await advance();
    const hidden = await f.store.latestDirectPublication(f.record);
    expect(hidden).toMatchObject({
      phase: "live",
      action: "unpublish",
      publicationId: hide.operationId,
      inventoryVersion: published + 1,
      blocked: null,
    });
    expect(hidden?.verifiedAt).toBeGreaterThan(0);
    const active = await getPublished(env.CONTENT_DB, f.record);
    expect(active?.publicationId).toBe(hide.operationId);
    expect(sourceIsPublic(f.record, active!.source)).toBe(false);
    expect(parseEditorialSource(active!.source).body).toBe(
      parseEditorialSource(source).body,
    );
    const slug = `/writing/${f.record.id}`;
    expect(
      (await readerTransport(new URL(slug, "https://anipotts.com"))).status,
    ).toBe(404);
    // Private preview and recovery must never undo an unpublish.
    const preview = (revision: number) =>
      readEditorialPreviewSource(
        new URL(
          `https://admin.example.test/preview/record?revision=${revision}`,
        ),
        {
          draft: () => f.store.get(f.record),
          baseline: () => readPublishedBase(env.CONTENT_DB, f.record),
        },
      );
    expect(await preview(1)).toEqual({ status: "found", source });
    const discarded = await f.store.discard(f.record, 1);
    expect(await preview(discarded.revision)).toEqual({ status: "stale" });
    const restored = await f.store.restore(f.record, discarded.revision);
    expect(await preview(1)).toEqual({ status: "stale" });
    expect(await preview(restored.revision)).toEqual({
      status: "found",
      source,
    });
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(
      published + 1,
    );
    expect(
      (await readerTransport(new URL(slug, "https://anipotts.com"))).status,
    ).toBe(404);

    const again = await readPublishedBase(env.CONTENT_DB, f.record);
    expect(again.publicationId).toBe(hide.operationId);
    const republish: StartDirectPublication = {
      record: f.record,
      operationId: crypto.randomUUID(),
      expectedRevision: restored.revision,
      reviewedSourceSha256: hash(source),
      expectedPublicationId: again.publicationId,
      expectedBaselineSha256: again.sourceSha256,
    };
    expect((await f.store.startDirectPublication(republish)).ok).toBe(true);
    await quiet(f.store);
    await advance();
    await advance();
    await advance();
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "live",
      action: "publish",
      publicationId: republish.operationId,
      inventoryVersion: published + 2,
    });
    expect((await getPublished(env.CONTENT_DB, f.record))?.source).toBe(source);
    expect(
      (await readerTransport(new URL(slug, "https://anipotts.com"))).status,
    ).toBe(200);
    // Full history stays: publish, unpublish and publish again, newest first.
    expect(
      (await listPublicationHistory(env.CONTENT_DB, f.record)).map(
        (entry) => entry.publicationId,
      ),
    ).toEqual([republish.operationId, hide.operationId, f.input.operationId]);
  });

  it("hides a bundled project and clears its homepage placement in the hidden revision only", async () => {
    const record = { kind: "work" as const, id: "agents" };
    const bundled = sampleRecords().find(
      (entry) => entry.record.kind === "work" && entry.record.id === "agents",
    )!;
    expect(sourceIsPublic(record, bundled.source)).toBe(true);
    const store = env.DIRECT_EDITORIAL.getByName(crypto.randomUUID());
    const hide = await unpublishInput(record);
    // No private draft exists; unpublishing does not need one.
    expect(await store.get(record)).toBeNull();
    expect((await store.startDirectPublication(hide)).ok).toBe(true);
    await quiet(store);
    let now = Date.now();
    for (let step = 0; step < 3; step++) {
      now += 6000;
      await runInDurableObject(store, async (_instance, state) => {
        await new DirectPublisher(state.storage, {
          db: env.CONTENT_DB,
          media: env.CONTENT_MEDIA,
          readDraft: () => null,
          readMedia: async () => null,
          acknowledge: () => {},
          transport: readerTransport,
          now: () => now,
        }).alarm();
      });
      await quiet(store);
    }
    expect(await store.latestDirectPublication(record)).toMatchObject({
      phase: "live",
      action: "unpublish",
      blocked: null,
    });
    const data = parseEditorialSource(
      (await getPublished(env.CONTENT_DB, record))!.source,
    ).data as Record<string, unknown>;
    expect(data).toMatchObject({
      public_state: "hidden",
      homepage_placement: "none",
    });
    expect(
      (await readerTransport(new URL("/work/agents", "https://anipotts.com")))
        .status,
    ).toBe(404);
  });

  it("refuses pages, hidden records, a changed public source and a review of different text", async () => {
    const f = await fixture();
    const page = { kind: "page" as const, id: "home" as const };
    const home = await readPublishedBase(env.CONTENT_DB, page);
    expect(
      await f.store.startDirectPublication({
        record: page,
        operationId: crypto.randomUUID(),
        expectedRevision: 1,
        reviewedSourceSha256: home.sourceSha256,
        expectedPublicationId: home.publicationId,
        expectedBaselineSha256: home.sourceSha256,
        action: "unpublish",
        baselineSource: home.source,
      }),
    ).toEqual({ ok: false, code: "unpublish_unsupported" });
    const record = {
      kind: "writing" as const,
      id: "search-will-be-dead-by-2030",
    };
    const input = await unpublishInput(record);
    expect(
      await f.store.startDirectPublication({
        ...input,
        baselineSource: `${input.baselineSource}\nchanged`,
      }),
    ).toEqual({ ok: false, code: "baseline_changed" });
    expect(
      await f.store.startDirectPublication({
        ...input,
        reviewedSourceSha256: input.expectedBaselineSha256,
      }),
    ).toEqual({ ok: false, code: "revision_conflict" });
    const draftOnly = {
      kind: "writing" as const,
      id: "jpegmafia-is-our-kanye-west",
    };
    const draftBase = await readPublishedBase(env.CONTENT_DB, draftOnly);
    expect(
      await f.store.startDirectPublication({
        record: draftOnly,
        operationId: crypto.randomUUID(),
        expectedRevision: 1,
        reviewedSourceSha256: draftBase.sourceSha256,
        expectedPublicationId: draftBase.publicationId,
        expectedBaselineSha256: draftBase.sourceSha256,
        action: "unpublish",
        baselineSource: draftBase.source,
      }),
    ).toEqual({ ok: false, code: "already_hidden" });
    expect((await getPublished(env.CONTENT_DB, record))?.publicationId).toBe(
      `git-seed.writing.${record.id}`,
    );
  });

  it("waits while the homepage still features the article and writes nothing", async () => {
    const record = {
      kind: "writing" as const,
      id: "saturdays-are-for-claude-code",
    };
    const store = env.DIRECT_EDITORIAL.getByName(crypto.randomUUID());
    const before = (await getPublishedInventory(env.CONTENT_DB)).version;
    expect(
      await store.startDirectPublication(await unpublishInput(record)),
    ).toMatchObject({
      ok: false,
      code: "invalid_snapshot",
      issues: expect.arrayContaining([
        {
          record: { kind: "page", id: "home" },
          field: "sections.latest_thoughts.writing_slugs.0",
          code: "featured_writing_unavailable",
        },
      ]),
    });
    expect(await store.latestDirectPublication(record)).toBeNull();
    expect((await getPublished(env.CONTENT_DB, record))?.publicationId).toBe(
      `git-seed.writing.${record.id}`,
    );
    expect((await getPublishedInventory(env.CONTENT_DB)).version).toBe(before);
  });

  it("does not claim an unpublish verified while the reader still serves or lists it", async () => {
    const f = await fixture();
    const drive = async (transport: typeof fetch = readerTransport) => {
      await f.advance({ transport });
      await quiet(f.store);
    };
    expect((await f.store.startDirectPublication(f.input)).ok).toBe(true);
    await quiet(f.store);
    for (let step = 0; step < 3; step++) await drive();
    const hide = await unpublishInput(f.record as UnpublishableRecord);
    expect((await f.store.startDirectPublication(hide)).ok).toBe(true);
    await quiet(f.store);
    await drive();
    await drive();
    const slug = f.record.id;
    const stale: Array<[string, typeof fetch]> = [
      // An old reader still reports the article visible.
      ["metadata", publicTransport],
      // The detail route still renders.
      [
        "detail",
        async (input, init) =>
          new URL(String(input)).pathname === `/writing/${slug}`
            ? new Response("still here", {
                headers: {
                  "X-Content-Version": String(
                    (await getPublishedInventory(env.CONTENT_DB)).version,
                  ),
                },
              })
            : readerTransport(input, init),
      ],
      // The feed still names it.
      [
        "feed",
        async (input, init) => {
          const response = await readerTransport(input, init);
          return new URL(String(input)).pathname === "/feed.xml"
            ? new Response(
                `<link>https://anipotts.com/writing/${slug}</link>`,
                {
                  headers: response.headers,
                },
              )
            : response;
        },
      ],
      // A 404 from an older inventory is not proof for this one.
      [
        "version",
        async (input, init) => {
          const response = await readerTransport(input, init);
          return new URL(String(input)).pathname === `/writing/${slug}`
            ? new Response(null, {
                status: 404,
                headers: { "X-Content-Version": "1" },
              })
            : response;
        },
      ],
    ];
    for (const [, transport] of stale) {
      // Past any retry backoff, so every stale reader is actually consulted.
      f.elapse(300_000);
      let consulted = false;
      await drive((input, init) => {
        consulted = true;
        return transport(input, init);
      });
      expect(consulted).toBe(true);
      expect(
        (await f.store.latestDirectPublication(f.record))?.verifiedAt,
      ).toBeNull();
    }
    f.elapse(300_000);
    await drive();
    expect(await f.store.latestDirectPublication(f.record)).toMatchObject({
      phase: "live",
      action: "unpublish",
    });
  });
});
