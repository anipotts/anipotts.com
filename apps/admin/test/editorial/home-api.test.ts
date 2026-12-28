/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from "cloudflare:workers";
import { beforeAll, describe, it, expect } from "vitest";
import {
  getPublishedInventory,
  publishDirect,
  DIRECT_PUBLICATION_SCHEMA_SQL,
  DIRECT_PUBLICATION_CONTRACT_MIGRATION_SQL,
} from "@anipotts/content/editorial/direct-publication";
import { readPublishedBase } from "../../src/lib/editorial-published-base";
import { sampleRecords } from "../support/sample-content";

beforeAll(async () => {
  await env.CONTENT_DB.batch(
    [
      ...DIRECT_PUBLICATION_SCHEMA_SQL,
      ...DIRECT_PUBLICATION_CONTRACT_MIGRATION_SQL,
    ].map((sql) => env.CONTENT_DB.prepare(sql)),
  );
  // Direct-publication API fixtures require an explicit active CMS baseline.
  for (const { record, source } of sampleRecords()) {
    const inventory = await getPublishedInventory(env.CONTENT_DB);
    await publishDirect(env.CONTENT_DB, {
      contentSchemaVersion: 1,
      record,
      source,
      revision: 1,
      operationId: `git-seed.${record.kind}.${record.id}`,
      expectedPublicationId: null,
      expectedInventoryVersion: inventory.version,
      publishedAt: "2026-09-20T00:00:00Z",
    });
  }
});
import {
  homeEditorApi,
  homeRecord,
  type HomeBase,
} from "../../src/lib/editorial-home-api";
import type { Draft } from "../../src/editorial/draft-store";
import { gitBlobSha1 } from "../../src/lib/crypto";
const base = async () => ({
  source: "original",
  publicationId: "published-receipt",
  sourceSha256: "a".repeat(64),
  inventoryVersion: 1,
});
const draftBase = {
  basePublicationId: "published-receipt",
  baseSourceSha256: "a".repeat(64),
};
const csrf = "c".repeat(64);
const request = (action: string, body: unknown, headers = {}) =>
  new Request(`https://admin.anipotts.com/api/editorial/${action}`, {
    method: "POST",
    headers: {
      Origin: "https://admin.anipotts.com",
      "Content-Type": "application/json",
      Cookie: `__Host-editorial-csrf=${csrf}`,
      "X-Editorial-CSRF": csrf,
      ...headers,
    },
    body: JSON.stringify(body),
  });
describe("home API with real SQLite", () => {
  it("serves bounded private history pages independently of Git availability", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    for (let revision = 0; revision < 3; revision++) {
      await storage.save({
        ...draftBase,
        record: homeRecord,
        source: `source ${revision + 1}`,
        expectedRevision: revision,
        requestId: crypto.randomUUID(),
      });
    }
    const snapshot = await homeEditorApi(
      new Request("https://admin.anipotts.com/api/editorial/record"),
      storage,
      base,
    );
    expect(await snapshot.json()).toMatchObject({
      history: [],
      nextBeforeRevision: null,
      // Without a publisher (local development) the editor matches production.
      publicationMode: "direct",
      publishing: "not_configured",
    });
    const read = (query: string) =>
      homeEditorApi(
        new Request(
          `https://admin.anipotts.com/api/editorial/history?${query}`,
        ),
        storage,
        async () => {
          throw new Error("Git unavailable");
        },
      );
    const current = await homeEditorApi(
      new Request("https://admin.anipotts.com/api/editorial/draft"),
      storage,
      async () => {
        throw new Error("Git unavailable");
      },
    );
    expect(current.headers.get("Cache-Control")).toContain("no-store");
    expect(await current.json()).toMatchObject({
      draft: { source: "source 3", revision: 3 },
    });
    const first = await read("limit=2");
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toContain("no-store");
    expect(await first.json()).toMatchObject({
      history: [{ revision: 3 }, { revision: 2 }],
      nextBeforeRevision: 2,
    });
    expect(await (await read("beforeRevision=2&limit=2")).json()).toMatchObject(
      {
        history: [{ revision: 1 }],
        nextBeforeRevision: null,
      },
    );
    for (const query of [
      "limit=101",
      "limit=0",
      "limit=2.5",
      "beforeRevision=-1",
      "beforeRevision=NaN",
      "beforeRevision=9007199254740992",
    ]) {
      const response = await read(query);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_history_page" });
    }
    const differentRecord = await read("kind=page&id=work");
    expect(await differentRecord.json()).toEqual({
      history: [],
      nextBeforeRevision: null,
    });
  });
  it("rebases only an explicitly reviewed upstream version and retains source history", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    await storage.save({
      ...draftBase,
      record: homeRecord,
      source: "retained draft",
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
    });
    const upstream = {
      source: "upstream edit",
      publicationId: "newer-receipt",
      sourceSha256: "e".repeat(64),
      inventoryVersion: 2,
    };
    const input = {
      source: "reconciled draft",
      expectedRevision: 1,
      requestId: crypto.randomUUID(),
      expectedPublicationId: upstream.publicationId,
      expectedBaselineSha256: upstream.sourceSha256,
    };
    const rebase = (body: unknown, headers = {}) =>
      homeEditorApi(
        request("rebase", body, headers),
        storage,
        async () => upstream,
      );
    expect(
      (await rebase(input, { Origin: "https://evil.example" })).status,
    ).toBe(403);
    // Either half of what was compared can go stale. A missing one never matches.
    for (const stale of [
      { expectedBaselineSha256: "f".repeat(64) },
      { expectedPublicationId: "published-receipt" },
      { expectedPublicationId: undefined },
    ])
      expect((await rebase({ ...input, ...stale })).status).toBe(409);
    expect((await storage.get(homeRecord))?.revision).toBe(1);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await rebase(input);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        ok: true,
        draft: {
          source: input.source,
          basePublicationId: upstream.publicationId,
          baseSourceSha256: upstream.sourceSha256,
          revision: 2,
        },
      });
    }
    expect(
      (await rebase({ ...input, requestId: crypto.randomUUID() })).status,
    ).toBe(409);
    expect(
      (await storage.history(homeRecord)).map((draft) => draft.source),
    ).toEqual(["reconciled draft", "retained draft"]);
    const saved = await homeEditorApi(
      request("save", {
        source: "further edit",
        expectedRevision: 2,
        requestId: crypto.randomUUID(),
      }),
      storage,
      base,
    );
    expect(await saved.json()).toMatchObject({
      ok: true,
      draft: {
        revision: 3,
        basePublicationId: upstream.publicationId,
        baseSourceSha256: upstream.sourceSha256,
      },
    });
  });
  it("requires disclosure and CSRF, accepts a reviewed revision once, and isolates status", async () => {
    const storage = env.DIRECT_EDITORIAL.getByName(crypto.randomUUID());
    const record = { kind: "writing", id: "essay" } as const;
    const source =
      "---\ntitle: my essay\nsummary: summary\nstatus: published\npublished_at: 2026-09-08\n---\nprivate until published\n";
    await storage.save({
      ...draftBase,
      record,
      source,
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
    });
    const { publicationSourceHash } =
      await import("@anipotts/content/editorial/publication-contract");
    const body = {
      expectedRevision: 1,
      operationId: crypto.randomUUID(),
      discloseSource: true,
      reviewedSourceSha256: await publicationSourceHash(source),
      expectedBaselineSha256: (await readPublishedBase(env.CONTENT_DB, record))
        .sourceSha256,
      expectedPublicationId: null,
    };
    const scoped = (action: string, payload: unknown, headers = {}) => {
      const original = request(action, payload, headers);
      return new Request(`${original.url}?kind=writing&id=essay`, original);
    };
    const publisher = { storage, enabled: true };
    expect(
      (
        await homeEditorApi(
          scoped("publish", body, { Origin: "https://evil.example" }),
          storage,
          base,
          publisher,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await homeEditorApi(
          scoped("publish", { ...body, discloseSource: false }),
          storage,
          base,
          publisher,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await homeEditorApi(scoped("publish", body), storage, base, {
          ...publisher,
          enabled: false,
        })
      ).status,
    ).toBe(503);
    expect(await storage.latestDirectPublication(record)).toBeNull();
    for (let i = 0; i < 2; i++) {
      const response = await homeEditorApi(
        scoped("publish", body),
        storage,
        base,
        publisher,
      );
      expect(response.status).toBe(202);
      const value = await response.json();
      expect(value).toMatchObject({
        publication: {
          id: body.operationId,
          phase: "validate",
          mode: "direct",
        },
      });
      expect(JSON.stringify(value)).not.toContain(source);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    }
    const wrong = await homeEditorApi(
      new Request(
        `https://admin.anipotts.com/api/editorial/publication?kind=work&id=essay&operationId=${body.operationId}`,
      ),
      storage,
      base,
      publisher,
    );
    expect(await wrong.json()).toEqual({ publication: null });
  });
  it("isolates work and writing drafts even when they share an id", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    for (const kind of ["work", "writing"] as const) {
      const original = request("save", {
        source: `private ${kind} edit`,
        expectedRevision: 0,
        requestId: crypto.randomUUID(),
      });
      const scoped = new Request(
        `${original.url}?kind=${kind}&id=shared-title`,
        original,
      );
      const response = await homeEditorApi(scoped, storage, async (record) => {
        expect(record).toEqual({ kind, id: "shared-title" });
        return base();
      });
      expect(response.status).toBe(200);
    }
    expect(
      (await storage.get({ kind: "work", id: "shared-title" }))?.source,
    ).toBe("private work edit");
    expect(
      (await storage.get({ kind: "writing", id: "shared-title" }))?.source,
    ).toBe("private writing edit");
    expect(await storage.get(homeRecord)).toBeNull();
  });
  it("rejects path traversal identities before reading source or storage", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const response = await homeEditorApi(
      new Request(
        "https://admin.anipotts.com/api/editorial/record?kind=work&id=..%2Fsecrets",
      ),
      storage,
      async () => {
        throw new Error("must not read");
      },
    );
    expect(response.status).toBe(400);
  });
  it("saves malformed intermediate text, fixes the published base server-side, and retains a conflicting edit", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const body = {
      source: "unfinished: [",
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
      basePublicationId: "forged",
      path: "workflows/publish.yml",
    };
    const first = await homeEditorApi(request("save", body), storage, base);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      ok: true,
      valid: false,
      draft: { ...draftBase, revision: 1 },
    });
    expect(first.headers.get("Cache-Control")).toBe("private, no-store");
    const conflict = await homeEditorApi(
      request("save", {
        ...body,
        source: "other",
        requestId: crypto.randomUUID(),
      }),
      storage,
      base,
    );
    expect(conflict.status).toBe(409);
    expect((await storage.get(homeRecord))?.source).toBe(body.source);
    expect(await storage.history(homeRecord)).toHaveLength(1);
  });
  it("rejects cross-origin and missing CSRF without creating drafts", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    for (const headers of [
      { Origin: "https://evil.example" },
      { Cookie: "" },
    ]) {
      const response = await homeEditorApi(
        request(
          "save",
          {
            source: "text",
            expectedRevision: 0,
            requestId: crypto.randomUUID(),
          },
          headers,
        ),
        storage,
        base,
      );
      expect(response.status).toBe(403);
    }
    expect(await storage.get(homeRecord)).toBeNull();
  });
  it("discards and recovers without deleting source or revisions", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    await homeEditorApi(
      request("save", {
        source: "private",
        expectedRevision: 0,
        requestId: crypto.randomUUID(),
      }),
      storage,
      base,
    );
    expect(
      (
        await homeEditorApi(
          request("discard", { expectedRevision: 1 }),
          storage,
          base,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await homeEditorApi(
          request("restore", { expectedRevision: 1 }),
          storage,
          base,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await homeEditorApi(
          request("restore", { expectedRevision: 2 }),
          storage,
          base,
        )
      ).status,
    ).toBe(200);
    expect(await storage.get(homeRecord)).toMatchObject({
      source: "private",
      revision: 3,
      discardedAt: null,
    });
  });
});

it("answers not found for the retired repository publisher actions", async () => {
  const storage = env.DIRECT_EDITORIAL.getByName(crypto.randomUUID());
  const publisher = { storage, enabled: true };
  for (const action of ["publication-queue", "legacy-publication"]) {
    const response = await homeEditorApi(
      new Request(
        `https://admin.anipotts.com/api/editorial/${action}?kind=writing&id=essay&operationId=${crypto.randomUUID()}`,
      ),
      storage,
      base,
      publisher,
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  }
  const cancel = request("cancel-legacy-publication", {
    expectedRevision: 1,
    operationId: crypto.randomUUID(),
    expectedVersion: 0,
  });
  const response = await homeEditorApi(
    new Request(`${cancel.url}?kind=writing&id=essay`, cancel),
    storage,
    base,
    publisher,
  );
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "not_found" });
  expect(
    await storage.latestDirectPublication({ kind: "writing", id: "essay" }),
  ).toBeNull();
});

describe("direct publisher API boundary", () => {
  it("requires versioned review identities before dispatching any direct intent", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    let calls = 0;
    const direct = {
      startDirectPublication: async () => {
        calls++;
        throw new Error("unexpected activation");
      },
      latestDirectPublication: async () => null,
      directPublicationStatus: async () => null,
      retryDirectPublication: async () => ({
        ok: false as const,
        code: "publication_conflict" as const,
      }),
      cancelDirectPublication: async () => ({
        ok: false as const,
        code: "publication_conflict" as const,
      }),
    };
    const result = await homeEditorApi(
      request("publish", {
        expectedRevision: 1,
        operationId: crypto.randomUUID(),
        discloseSource: true,
      }),
      storage,
      base,
      { storage: direct, enabled: true },
    );
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({
      error: "publication_review_upgrade_required",
    });
    expect(calls).toBe(0);
  });
  it("forwards bounded preflight field issues with a private conflict response", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const issues = [
      {
        record: { kind: "writing" as const, id: "essay" },
        field: "summary",
        code: "invalid_field",
      },
    ];
    const direct = {
      startDirectPublication: async () => ({
        ok: false as const,
        code: "invalid_snapshot" as const,
        issues,
      }),
      latestDirectPublication: async () => null,
      directPublicationStatus: async () => null,
      retryDirectPublication: async () => ({
        ok: false as const,
        code: "publication_conflict" as const,
      }),
      cancelDirectPublication: async () => ({
        ok: false as const,
        code: "publication_conflict" as const,
      }),
    };
    const req = request("publish", {
      expectedRevision: 1,
      operationId: crypto.randomUUID(),
      reviewedSourceSha256: "a".repeat(64),
      expectedBaselineSha256: "b".repeat(64),
      expectedPublicationId: null,
      discloseSource: true,
    });
    const response = await homeEditorApi(
      new Request(req.url + "?kind=writing&id=essay", req),
      storage,
      base,
      { storage: direct, enabled: true },
    );
    expect(response.status).toBe(409);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      error: "invalid_snapshot",
      issues,
    });
  });
  it("unpublishes with the public source from the server's own read", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const record = { kind: "writing", id: "api-unpublish" } as const;
    const publicSource =
      "---\ntitle: Test\nsummary: Example\nstatus: published\npublished_at: 2026-09-20\n---\nBody";
    const received: unknown[] = [];
    const direct = {
      startDirectPublication: async (input: unknown) => {
        received.push(input);
        return { ok: false as const, code: "already_hidden" as const };
      },
      latestDirectPublication: async () => null,
      directPublicationStatus: async () => null,
      retryDirectPublication: async () => ({
        ok: false as const,
        code: "publication_conflict" as const,
      }),
      cancelDirectPublication: async () => ({
        ok: false as const,
        code: "publication_conflict" as const,
      }),
    };
    const body = {
      expectedRevision: 0,
      operationId: crypto.randomUUID(),
      reviewedSourceSha256: "b".repeat(64),
      expectedBaselineSha256: "c".repeat(64),
      expectedPublicationId: "published-receipt",
      // A browser-supplied source is ignored; the route reads its own.
      baselineSource: "---\ntitle: forged\n---\n",
    };
    const req = request("unpublish", body);
    const result = await homeEditorApi(
      new Request(req.url + "?kind=writing&id=api-unpublish", req),
      storage,
      async () => ({
        ...(await base()),
        source: publicSource,
        publicationId: "published-receipt",
      }),
      { storage: direct, enabled: true },
    );
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({ error: "already_hidden" });
    expect(received).toEqual([
      {
        record,
        operationId: body.operationId,
        expectedRevision: 1,
        reviewedSourceSha256: body.reviewedSourceSha256,
        expectedBaselineSha256: body.expectedBaselineSha256,
        expectedPublicationId: "published-receipt",
        action: "unpublish",
        baselineSource: publicSource,
      },
    ]);
  });
});

it("direct API returns the original publication when another intent already owns the record", async () => {
  const storage = env.DIRECT_EDITORIAL.getByName(crypto.randomUUID());
  const record = { kind: "writing", id: "held-api" } as const;
  const source =
    "---\ntitle: Test\nsummary: Example\nstatus: published\npublished_at: 2026-09-20\n---\nBody";
  await storage.save({
    ...draftBase,
    record,
    source,
    expectedRevision: 0,
    requestId: crypto.randomUUID(),
  });
  const { publicationSourceHash } =
    await import("@anipotts/content/editorial/publication-contract");
  const input = {
    record,
    operationId: crypto.randomUUID(),
    expectedRevision: 1,
    reviewedSourceSha256: await publicationSourceHash(source),
    expectedBaselineSha256: (await readPublishedBase(env.CONTENT_DB, record))
      .sourceSha256,
    expectedPublicationId: null,
  };
  const original = await storage.startDirectPublication(input);
  expect(original.ok).toBe(true);
  const req = request("publish", {
    ...input,
    operationId: crypto.randomUUID(),
    discloseSource: true,
  });
  const result = await homeEditorApi(
    new Request(req.url + "?kind=writing&id=held-api", req),
    storage,
    base,
    { storage, enabled: true },
  );
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({
    error: "publication_in_progress",
    publication: { id: input.operationId, revision: 1, mode: "direct" },
  });
});

describe("private project creation", () => {
  it("creates and replays one private record, rejects collisions and remains unpublished", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const record = { kind: "work", id: "fresh-project" } as const;
    const body = {
      title: "Fresh project",
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
    };
    const missingBase = async () => ({
      ...(await base()),
      publicationId: null,
    });
    const create = (payload = body, readBase = missingBase) =>
      homeEditorApi(
        request("create?kind=work&id=fresh-project", payload),
        storage,
        readBase,
      );
    const response = await create();
    expect(response.status).toBe(201);
    const first = await response.json();
    expect(first).toMatchObject({
      ok: true,
      draft: { revision: 1, basePublicationId: null },
    });
    expect(await (await create()).json()).toEqual(first);
    expect(
      (await create({ ...body, requestId: crypto.randomUUID() })).status,
    ).toBe(409);
    const stored = await storage.get(record);
    expect(stored?.source).toContain("public_state: hidden");
    expect(stored?.source).toContain("homepage_placement: none");
    expect(await storage.listProjectDrafts()).toEqual([stored]);
    expect(await storage.listWritingDrafts()).toEqual([]);
    expect(await storage.history(record)).toHaveLength(1);
    expect(
      (
        await homeEditorApi(
          request("create?kind=work&id=existing-project", body),
          storage,
          base,
        )
      ).status,
    ).toBe(409);
    expect(
      await storage.get({ kind: "work", id: "existing-project" }),
    ).toBeNull();
  });
  it("creates a record from another one's text", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const source = "---\ntitle: Copied\npublic_state: hidden\n---\nKept.\n";
    const response = await homeEditorApi(
      request("create?kind=work&id=copied-project", {
        title: "Copied",
        source,
        expectedRevision: 0,
        requestId: crypto.randomUUID(),
      }),
      storage,
      async () => ({ ...(await base()), publicationId: null }),
    );
    expect(response.status).toBe(201);
    expect(
      (await storage.get({ kind: "work", id: "copied-project" }))?.source,
    ).toBe(source);
  });
  it("rejects invalid project identity and creation details before writing", async () => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    const missingBase = async () => ({
      ...(await base()),
      publicationId: null,
    });
    const body = {
      title: "Fresh project",
      expectedRevision: 0,
      requestId: crypto.randomUUID(),
    };
    for (const title of ["", " ", "x".repeat(301)]) {
      expect(
        (
          await homeEditorApi(
            request("create?kind=work&id=invalid", { ...body, title }),
            storage,
            missingBase,
          )
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await homeEditorApi(
          request("create?kind=work&id=../escape", body),
          storage,
          missingBase,
        )
      ).status,
    ).toBe(400);
    expect(await storage.listProjectDrafts()).toEqual([]);
  });
});

it("preserves independent compact rich fields through private save, reload and history", async () => {
  const { parseEditorialSource, setEditorialField } =
    await import("@anipotts/content/editorial/source");
  const original = `---
# retained comment
sections:
  intro: { visible: true, label: Intro, heading: Hello, subheading: Default copy }
  past_work: { visible: true, label: Work, heading: Work }
  latest_thoughts: { visible: true, label: Writing, heading: Writing }
section_order: [intro, past_work, latest_thoughts]
mentions: {}
---
Retained body.
`;
  const storage = env.EDITORIAL.getByName(crypto.randomUUID());
  await storage.save({
    ...draftBase,
    record: homeRecord,
    source: original,
    expectedRevision: 0,
    requestId: crypto.randomUUID(),
  });
  let updated = setEditorialField(
    original,
    ["sections", "intro", "subheading_compact"],
    "**Compact** copy",
  );
  updated = setEditorialField(
    updated,
    ["sections", "intro", "subheading_compact_format"],
    "markdown",
  );
  const saved = await homeEditorApi(
    request("save", {
      source: updated,
      expectedRevision: 1,
      requestId: crypto.randomUUID(),
    }),
    storage,
    base,
  );
  expect(saved.status).toBe(200);
  const reloaded = await homeEditorApi(
    new Request("https://admin.anipotts.com/api/editorial/record"),
    storage,
    base,
  );
  const snapshot = (await reloaded.json()) as {
    draft: { source: string };
    history: unknown[];
  };
  expect(snapshot.draft.source).toBe(updated);
  expect(snapshot.history).toEqual([]);
  const parsed = parseEditorialSource(snapshot.draft.source);
  expect(parsed.document.getIn(["sections", "intro", "subheading"])).toBe(
    "Default copy",
  );
  expect(
    parsed.document.getIn(["sections", "intro", "subheading_format"]),
  ).toBeUndefined();
  expect(
    parsed.document.getIn(["sections", "intro", "subheading_compact_format"]),
  ).toBe("markdown");
  expect(parsed.body).toBe("Retained body.\n");
  expect(snapshot.draft.source).toContain("# retained comment");
  const history = await storage.history(homeRecord);
  expect(history.map((version) => version.source)).toEqual([updated, original]);
});

describe("saving a draft from before migration 0005", () => {
  const save = async (
    baseFileHash: string | null,
    readBase: () => Promise<HomeBase>,
  ) => {
    const storage = env.EDITORIAL.getByName(crypto.randomUUID());
    await env.CONTENT_DB.prepare(
      "INSERT INTO editorial_drafts (store,key,source,baseCommit,baseFileHash,revision,updatedAt) VALUES (?,?,?,?,?,1,1)",
    )
      .bind(
        storage.id.toString(),
        "content/public/pages/home.md",
        "old draft",
        "a".repeat(40),
        baseFileHash,
      )
      .run();
    const response = await homeEditorApi(
      request("save", {
        source: "edited",
        expectedRevision: 1,
        requestId: crypto.randomUUID(),
      }),
      storage,
      readBase,
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as { draft: Draft }).draft;
  };
  const unknown = { basePublicationId: null, baseSourceSha256: null };
  it("adopts the published version its old hash names", async () => {
    expect(await save(gitBlobSha1("original"), base)).toMatchObject(draftBase);
    const unpublished = async () => ({
      ...(await base()),
      publicationId: null,
    });
    expect(await save(null, unpublished)).toMatchObject({
      ...draftBase,
      basePublicationId: null,
    });
  });
  it("leaves the base unknown when the site changed or cannot be read", async () => {
    expect(await save(gitBlobSha1("older"), base)).toMatchObject(unknown);
    // Published since: text that never had a base must not claim this one.
    expect(await save(null, base)).toMatchObject(unknown);
    expect(
      await save(gitBlobSha1("original"), async () => {
        throw new Error("record_not_found");
      }),
    ).toMatchObject(unknown);
  });
});
