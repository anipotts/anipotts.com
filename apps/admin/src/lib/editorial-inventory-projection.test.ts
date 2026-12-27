import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Draft } from "../editorial/draft-store";
import { gitBlobSha1, sha256HexSync } from "./crypto";
import {
  inventoryChangedFields,
  inventoryDraftMetadata,
  inventoryIdentity,
  editorialInventoryGroups,
  editorialInventorySearch,
  projectEditorialInventory,
  readInventoryDrafts,
  type InventoryEntry,
} from "./editorial-inventory-projection";
const entries: InventoryEntry[] = [
  {
    collection: "writing",
    id: "post",
    data: {
      title: "Published title",
      summary: "Published summary",
      status: "published",
    },
  },
  { collection: "home", id: "home", data: { title: "Home" } },
  {
    collection: "projects",
    id: "project",
    data: { title: "Project", public_state: "listed" },
  },
];
function draft(overrides: Partial<Draft> = {}): Draft {
  return {
    key: "content/public/writing/post.md",
    source:
      "---\ntitle: Private title\nsummary: Private summary\nstatus: draft\n---\nBody",
    basePublicationId: "published-receipt",
    baseSourceSha256: "b".repeat(64),
    revision: 2,
    updatedAt: 1_000,
    discardedAt: null,
    ...overrides,
  };
}
describe("editorial inventory projection", () => {
  it("overlays a private title without replacing published state/provenance or duplicating records", () => {
    const records = projectEditorialInventory(entries, [draft()]);
    expect(records).toHaveLength(3);
    expect(records[0]).toMatchObject({
      title: "Private title",
      summary: "Private summary",
      status: "published",
      intendedVisibility: "draft",
      changesPending: true,
      privateRevision: 2,
      publishedUpdated: undefined,
      updated: { source: "private" },
      href: "/content/writing/post",
    });
    expect(editorialInventorySearch(records)[0]).toMatchObject({
      label: "Private title",
      href: records[0]!.href,
    });
    expect(JSON.stringify(records)).not.toContain("baseSourceSha256");
    expect(JSON.stringify(records)).not.toContain("---");
  });
  // A seed activation is a real CMS publication with exact source provenance.
  const SEEDED_AT = "2026-09-21T17:09:31.683Z";
  it("uses the active CMS seed publication time", () => {
    const [record] = projectEditorialInventory(
      [
        {
          ...entries[0]!,
          publishedAt: SEEDED_AT,
          publicationId: "git-seed.writing.post",
        },
      ],
      [],
    );
    expect(record!.updated).toEqual({ at: SEEDED_AT, source: "cms" });
    expect(record!.publishedUpdated).toEqual({ at: SEEDED_AT, source: "cms" });
  });
  it("reads an edited record's publish time", () => {
    const [record] = projectEditorialInventory(
      [
        {
          ...entries[0]!,
          publishedAt: "2026-09-21T21:03:36Z",
          publicationId: "pub-2",
        },
      ],
      [],
    );
    expect(record).toMatchObject({
      status: "published",
      updated: { at: "2026-09-21T21:03:36.000Z", source: "cms" },
      publishedUpdated: { at: "2026-09-21T21:03:36.000Z", source: "cms" },
    });
  });
  it("reads an explicit unpublication as hidden from the site, never published", () => {
    const [writing, project] = projectEditorialInventory(
      [
        {
          ...entries[0]!,
          data: { ...entries[0]!.data, status: "draft" },
          publishedAt: "2026-09-21T22:00:00Z",
          publicationId: "pub-3",
        },
        {
          ...entries[2]!,
          data: { ...entries[2]!.data, public_state: "hidden" },
          publishedAt: "2026-09-21T22:05:00Z",
          publicationId: "pub-4",
        },
      ],
      [],
    );
    expect(writing).toMatchObject({
      status: "hidden",
      updated: { at: "2026-09-21T22:00:00.000Z", source: "hidden" },
    });
    expect(project).toMatchObject({
      status: "hidden",
      updated: { at: "2026-09-21T22:05:00.000Z", source: "hidden" },
    });
  });
  it("never counts a publication without an id", () => {
    const [record] = projectEditorialInventory(
      [
        {
          ...entries[0]!,
          publishedAt: "2026-09-21T15:00:00Z",
        },
      ],
      [],
    );
    expect(record!.updated).toBeUndefined();
  });
  it("keeps the private draft time while changes are pending over a newer publish", () => {
    const [record] = projectEditorialInventory(
      [
        {
          ...entries[0]!,
          publishedAt: "2026-09-21T15:00:00Z",
          publicationId: "pub-1",
        },
      ],
      [draft({ updatedAt: Date.parse("2026-09-22T09:00:00Z") })],
    );
    expect(record).toMatchObject({
      updated: { at: "2026-09-22T09:00:00.000Z", source: "private" },
      publishedUpdated: { at: "2026-09-21T15:00:00.000Z", source: "cms" },
    });
  });
  it("does not call a retained draft pending when its source equals the published version", () => {
    const { source } = draft();
    const pending = (base: Partial<Draft>) =>
      projectEditorialInventory(entries, [draft(base)])[0]!.changesPending;
    const baseSourceSha256 = sha256HexSync(source);
    expect(pending({ baseSourceSha256 })).toBe(false);
    // The same text with no publication behind it has never gone out.
    expect(pending({ baseSourceSha256, basePublicationId: null })).toBe(true);
  });
  it("still compares a draft from before migration 0005 by its old Git hash", () => {
    const { source } = draft();
    const pending = (legacyBaseFileHash: string | null) =>
      projectEditorialInventory(entries, [
        draft({
          basePublicationId: null,
          baseSourceSha256: null,
          legacyBaseFileHash,
        }),
      ])[0]!.changesPending;
    expect(pending(gitBlobSha1(source))).toBe(false);
    expect(pending("b".repeat(40))).toBe(true);
    expect(pending(null)).toBe(true);
  });
  it("keeps malformed and empty-title drafts discoverable using published metadata", () => {
    expect(
      projectEditorialInventory(entries, [
        draft({ source: "---\ntitle: [\n---" }),
      ])[0],
    ).toMatchObject({
      title: "Published title",
      summary: "Published summary",
      changesPending: true,
    });
    expect(
      projectEditorialInventory(entries, [
        draft({ source: '---\ntitle: ""\nsummary: ""\n---' }),
      ])[0],
    ).toMatchObject({ title: "Published title", summary: "" });
  });
  it("adds private-only writing, marks deleted ones and rejects invalid identities", () => {
    const result = projectEditorialInventory(entries, [
      draft({
        key: "content/public/writing/new-post.md",
        basePublicationId: null,
      }),
      draft({ key: "content/public/writing/deleted.md", discardedAt: 2 }),
      draft({ key: "content/public/writing/../evil.md" }),
    ]);
    expect(result).toHaveLength(5);
    const find = (id: string) => result.find((record) => record.id === id);
    expect(find("new-post")).toMatchObject({
      status: "draft",
      changesPending: true,
    });
    expect(find("deleted")).toMatchObject({
      status: "deleted",
      changesPending: false,
    });
    expect(
      editorialInventorySearch(result).map((entry) => entry.label),
    ).toHaveLength(4);
  });
  it("uses latest revision and overlays page/project snapshots without changing grouping", () => {
    const result = projectEditorialInventory(entries, [
      draft({ revision: 1 }),
      draft({ revision: 3, source: "---\ntitle: Latest\n---" }),
      draft({
        key: "content/public/pages/home.md",
        source: "---\ntitle: Private home\n---",
      }),
    ]);
    expect(result[0]!.title).toBe("Latest");
    expect(
      editorialInventoryGroups(result)
        .find((group) => group.name === "website")!
        .records.map((record) => record.title),
    ).toEqual(["Private home"]);
    expect(
      editorialInventoryGroups(result)
        .find((group) => group.name === "work")!
        .records.map((record) => record.id),
    ).toEqual(["project"]);
  });
  it("keeps the other collections when one draft list fails", async () => {
    const page = draft({ key: "content/public/pages/home.md" });
    const result = await readInventoryDrafts({
      listWritingDrafts: async () => {
        throw Error("offline");
      },
      listProjectDrafts: async () => [],
      listPageDrafts: async () => [page],
    });
    expect(result).toEqual({ drafts: [page], unavailable: true });
    expect(projectEditorialInventory(entries, result.drafts)).toHaveLength(3);
  });
});

it("summarizes title, subtitle, body, visibility, tags and other property changes without source", () => {
  const entry: InventoryEntry = {
    collection: "writing",
    id: "post",
    body: "Original body\n",
    data: {
      title: "Original",
      summary: "Original summary",
      status: "published",
      published_at: new Date("2026-01-01"),
      tags: ["old"],
      content_type: "article",
    },
  };
  const records = projectEditorialInventory(
    [entry],
    [
      draft({
        source:
          "---\ntitle: Revised\nsummary: Revised summary\nstatus: draft\npublished_at: 2026-01-01\ntags: [new]\ncontent_type: note\n---\nNew body\n",
      }),
    ],
  );
  expect(records[0]!.changedFields).toEqual([
    "Title",
    "Subtitle",
    "Body",
    "Visibility",
    "Tags",
    "Properties",
  ]);
  expect(JSON.stringify(records[0]!.changedFields)).not.toContain("New body");
});
it("does not mistake YAML formatting, schema defaults, date coercion or CRLF for field changes", () => {
  const entry: InventoryEntry = {
    collection: "writing",
    id: "post",
    body: "Same body\n",
    data: {
      title: "Same",
      summary: "Summary",
      status: "published",
      published_at: new Date("2026-01-01"),
      tags: [],
      content_type: "article",
    },
  };
  const record = projectEditorialInventory(
    [entry],
    [
      draft({
        source:
          '---\r\nsummary: "Summary"\r\npublished_at: 2026-01-01T00:00:00Z\r\nstatus: published\r\ntitle: "Same"\r\n---\r\nSame body\r\n',
      }),
    ],
  )[0]!;
  expect(record.changesPending).toBe(true);
  expect(record.changedFields).toEqual([]);
});
it("does not guess missing body comparison or list every field for a private-only draft", () => {
  const entry: InventoryEntry = {
    collection: "writing",
    id: "post",
    data: {
      title: "Same",
      summary: "Summary",
      status: "draft",
      tags: [],
      content_type: "article",
    },
  };
  const source = "---\ntitle: Same\nsummary: Summary\n---\nUnknown body";
  expect(
    projectEditorialInventory([entry], [draft({ source })])[0]!.changedFields,
  ).toBeUndefined();
  expect(
    projectEditorialInventory([], [draft({ source })])[0]!.changedFields,
  ).toBeUndefined();
  expect(
    projectEditorialInventory([entry], [draft({ source: "broken" })])[0]!
      .changedFields,
  ).toBeUndefined();
});
it("recognizes meaningful Markdown formatting as a body change", () => {
  const entry: InventoryEntry = {
    collection: "writing",
    id: "post",
    body: "Same body",
    data: {
      title: "Same",
      summary: "Summary",
      status: "draft",
      tags: [],
      content_type: "article",
    },
  };
  expect(
    projectEditorialInventory(
      [entry],
      [
        draft({
          source: "---\ntitle: Same\nsummary: Summary\n---\n**Same body**",
        }),
      ],
    )[0]!.changedFields,
  ).toEqual(["Body"]);
});

it("identifies nested homepage copy and visibility without calling them generic properties", () => {
  const section = { visible: true, label: "Section", heading: "Heading" };
  const previous = {
    sections: {
      intro: { ...section, subheading: "Original subtitle" },
      past_work: section,
      latest_thoughts: section,
    },
    section_order: ["intro", "past_work", "latest_thoughts"],
    mentions: {},
  };
  const next = {
    ...previous,
    sections: {
      ...previous.sections,
      intro: {
        ...previous.sections.intro,
        heading: "New heading",
        subheading: "New subtitle",
      },
      past_work: { ...section, visible: false },
    },
  };
  // JSON object syntax is valid YAML and keeps this fixture independent of serializer output.
  expect(
    inventoryChangedFields(
      { collection: "home", id: "home", data: previous, body: "" },
      `---\n${JSON.stringify(next)}\n---\n`,
    ),
  ).toEqual(["Title", "Subtitle", "Visibility"]);
});

it("projects private page and project summaries into the same search inventory", () => {
  const records = projectEditorialInventory(
    [
      {
        collection: "projects",
        id: "demo",
        data: {
          title: "Demo",
          subtitle: "Old subtitle",
          public_state: "listed",
        },
      },
      {
        collection: "home",
        id: "home",
        data: { sections: { intro: { subheading: "Old home" } } },
      },
      {
        collection: "systemsPage",
        id: "systems",
        data: { hero_summary: "Original introduction" },
      },
    ],
    [
      draft({
        key: "content/public/projects/demo.md",
        source: "---\ncard_copy: New project card\n---\n",
      }),
      draft({
        key: "content/public/pages/home.md",
        source:
          '---\nsections: {intro: {subheading: "New home introduction"}}\n---\n',
      }),
      draft({
        key: "content/public/pages/systems.md",
        source: "---\nhero_summary: New systems introduction\n---\n",
      }),
    ],
  );
  expect(records.map((record) => record.summary)).toEqual([
    "New project card",
    "New home introduction",
    "New systems introduction",
  ]);
  const search = editorialInventorySearch(records);
  expect(search.map((item) => item.keywords[2])).toEqual(
    records.map((record) => record.summary),
  );
});

it("bounds the draft read, keeps what finished and ignores late results", async () => {
  vi.useFakeTimers();
  try {
    let finishWriting!: (value: Draft[]) => void;
    let rejectProjects!: (error: Error) => void;
    const home = draft({ key: "content/public/pages/home.md" });
    const reading = readInventoryDrafts({
      listWritingDrafts: () =>
        new Promise<Draft[]>((resolve) => {
          finishWriting = resolve;
        }),
      listProjectDrafts: () =>
        new Promise<Draft[]>((_, reject) => {
          rejectProjects = reject;
        }),
      listPageDrafts: async () => [home],
    });
    let result: Awaited<typeof reading> | undefined;
    void reading.then((value) => {
      result = value;
    });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(result).toEqual({ drafts: [home], unavailable: true });
    finishWriting([draft()]);
    rejectProjects(new Error("Late storage failure"));
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toEqual({ drafts: [home], unavailable: true });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("uses the same validated editor identities for every editable page family", () => {
  for (const [collection, id] of [
    ["home", "home"],
    ["workPage", "work"],
    ["writingPage", "writing"],
    ["systemsPage", "systems"],
  ]) {
    expect(inventoryIdentity({ collection, id })).toEqual({ kind: "page", id });
  }
  expect(
    inventoryIdentity({ collection: "workPage", id: "not-a-page" }),
  ).toBeNull();
});

it("keeps exact pending-work metadata without exposing a draft body or base hash", () => {
  const source =
    "---\ntitle: Private title\nsummary: Private summary\n---\nExact body marker";
  const digest = sha256HexSync(source);
  const privateMetadata = inventoryDraftMetadata(
    draft({ source, baseSourceSha256: digest }),
  );
  expect(privateMetadata).toMatchObject({
    title: "Private title",
    summary: "Private summary",
    changesPending: false,
  });
  expect(JSON.stringify(privateMetadata)).not.toContain("Exact body marker");
  expect(JSON.stringify(privateMetadata)).not.toContain(digest);
  expect(
    inventoryDraftMetadata(
      draft({
        source: source.replace("Exact body marker", "Changed body"),
        baseSourceSha256: digest,
      }),
    ).changesPending,
  ).toBe(true);
  const [record] = projectEditorialInventory(entries, [privateMetadata]);
  expect(record).toMatchObject({
    title: "Private title",
    status: "published",
    changesPending: false,
  });
});

it("lists private-only projects and routes them back to the project editor", async () => {
  const project = draft({
    key: "content/public/projects/new-project.md",
    basePublicationId: null,
    source:
      "---\ntitle: Private project\ndescription: Test only\npublic_state: hidden\n---\n",
  });
  const storage = {
    listWritingDrafts: async () => [],
    listProjectDrafts: async () => [project],
    listPageDrafts: async () => [],
  };
  const inventory = await readInventoryDrafts(storage);
  expect(inventory.unavailable).toBe(false);
  const records = projectEditorialInventory([], inventory.drafts);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    collection: "projects",
    id: "new-project",
    title: "Private project",
    status: "draft",
    href: "/content/projects/new-project",
    intendedVisibility: "hidden",
    changesPending: true,
  });
  expect(
    editorialInventoryGroups(records).find((group) => group.name === "work")
      ?.records,
  ).toHaveLength(1);
});

it("keeps homepage picker slugs tied to the public baseline rather than a private rename", () => {
  const records = projectEditorialInventory(
    [
      {
        collection: "writing",
        id: "post",
        data: { title: "Post", status: "published", slug: "public-address" },
      },
      {
        collection: "writing",
        id: "default-address",
        data: { title: "Default", status: "published" },
      },
    ],
    [
      draft({
        source:
          "---\ntitle: Private\nslug: private-address\nstatus: draft\n---\nBody",
      }),
    ],
  );
  expect(records[0]!.publishedSlug).toBe("public-address");
  expect(records[1]!.publishedSlug).toBe("default-address");
  const privateOnly = projectEditorialInventory([], [draft()]);
  expect(privateOnly[0]!.publishedSlug).toBeUndefined();
});

it("calls a record unknown, not a draft, when the published records can't be read", () => {
  const [record] = projectEditorialInventory([], [draft()], {
    publishedUnavailable: true,
  });
  expect(record).toMatchObject({ status: "unknown", changesPending: true });
  expect(record!.publishedUpdated).toBeUndefined();
  expect(record!.publishedSlug).toBeUndefined();
});

it("projects and searches use the current private identity, including removal", () => {
  const entry = {
    collection: "projects",
    id: "chainedchat",
    data: {
      title: "chained chat",
      public_state: "listed",
      identity: { logo_src: "/images/brand/chainedchat-logo.png" },
    },
  };
  const published = projectEditorialInventory([entry], []);
  expect(published[0].projectIdentity?.logo_src).toBe(
    "/images/brand/chainedchat-logo.png",
  );
  const current = projectEditorialInventory(
    [entry],
    [
      draft({
        key: "content/public/projects/chainedchat.md",
        source:
          "---\ntitle: chained chat\npublic_state: listed\nidentity:\n  logo_src: /images/brand/new.png\n  logo_tone: adaptive\n---\n",
      }),
    ],
  );
  expect(current[0].projectIdentity).toMatchObject({
    logo_src: "/images/brand/new.png",
    logo_tone: "adaptive",
  });
  expect(editorialInventorySearch(current)[0].projectIdentity).toEqual(
    current[0].projectIdentity,
  );
  const removed = projectEditorialInventory(
    [entry],
    [
      draft({
        key: "content/public/projects/chainedchat.md",
        source: "---\ntitle: chained chat\nidentity: {}\n---\n",
      }),
    ],
  );
  expect(removed[0].projectIdentity).not.toHaveProperty("logo_src");
});
