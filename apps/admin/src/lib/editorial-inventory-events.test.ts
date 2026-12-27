import { describe, expect, it } from "vitest";
import {
  applyEditorialRecordCreated,
  applyEditorialRecordSaved,
  parseEditorialRecordCreated,
  createInventoryView,
  parseEditorialRecordSaved,
  type EditorialRecordSaved,
} from "./editorial-inventory-events";
const row = {
  id: "post",
  collection: "writing",
  title: "Old",
  summary: "Old summary",
  href: "/content/writing/post",
  status: "published",
  privateRevision: 4,
  changesPending: true,
};
const search = {
  id: "content:writing:post",
  label: "Old",
  domain: "content" as const,
  kind: "writing",
  href: row.href,
  currentFact: "published; changes pending",
  source: "content inventory",
  freshness: "old",
  keywords: [],
};
const initial = () =>
  createInventoryView(
    [{ name: "writing", href: "/content?group=writing", records: [row] }],
    [search],
  );
const event: EditorialRecordSaved = {
  record: { kind: "writing", id: "post" },
  title: "New",
  summary: "New summary",
  revision: 5,
  updatedAt: "2026-09-12T01:00:00Z",
  changesPending: true,
};
describe("acknowledged inventory events", () => {
  it("updates safe metadata in inventory and search while retaining status and stable URL", () => {
    const before = initial();
    const next = applyEditorialRecordSaved(before, event);
    expect(next.groups![0]!.records[0]).toMatchObject({
      title: "New",
      summary: "New summary",
      status: "published",
      href: row.href,
      privateRevision: 5,
    });
    expect(next.searchEntries![0]).toMatchObject({
      label: "New",
      currentFact: "published; changes pending",
      href: row.href,
    });
    expect(before.groups![0]!.records[0].title).toBe("Old");
  });
  it("ignores older, duplicate, malformed and unrelated events", () => {
    const before = initial();
    for (const value of [
      { ...event, revision: 4 },
      { ...event, revision: 3 },
      { ...event, revision: NaN },
      { ...event, updatedAt: "bad" },
      { ...event, record: { kind: "writing", id: "missing" } },
      { ...event, changesPending: "yes" },
    ])
      expect(applyEditorialRecordSaved(before, value)).toBe(before);
    const next = applyEditorialRecordSaved(before, event);
    expect(applyEditorialRecordSaved(next, event)).toBe(next);
  });
  it("never copies raw source or claims the draft was published", () => {
    const parsed = parseEditorialRecordSaved({
      ...event,
      source: "PRIVATE BODY",
      status: "published",
    })!;
    expect(parsed).not.toHaveProperty("source");
    expect(parsed).not.toHaveProperty("status");
    const next = applyEditorialRecordSaved(initial(), {
      ...event,
      changesPending: false,
    });
    expect(next.searchEntries![0].currentFact).toBe("published");
  });
  it("maps project record kind to projects collection and excludes operational results", () => {
    const href = "/content/projects/demo";
    const current = createInventoryView(
      [
        {
          name: "work",
          href: "/content?group=work",
          records: [{ ...row, href, id: "demo", collection: "projects" }],
        },
      ],
      [{ ...search, href, domain: "system" }],
    );
    const next = applyEditorialRecordSaved(current, {
      ...event,
      record: { kind: "work", id: "demo" },
    });
    expect(next.groups![0].records[0].title).toBe("New");
    expect(next.searchEntries![0].label).toBe("Old");
  });

  it("reads a publish as Published, and an unpublication as hidden from the site (A-8)", () => {
    const published = applyEditorialRecordSaved(initial(), {
      ...event,
      changesPending: false,
      intendedVisibility: "published",
      publishedAt: "2026-09-12T02:00:00Z",
    });
    expect(published.groups?.[0]?.records[0]?.updated).toEqual({
      at: "2026-09-12T02:00:00.000Z",
      source: "cms",
    });
    const unpublished = applyEditorialRecordSaved(published, {
      ...event,
      revision: event.revision + 1,
      changesPending: false,
      intendedVisibility: "draft",
      publishedAt: "2026-09-12T03:00:00Z",
    });
    expect(unpublished.groups?.[0]?.records[0]).toMatchObject({
      status: "draft",
      updated: { at: "2026-09-12T03:00:00.000Z", source: "hidden" },
    });
  });

  it("clears pending changes once the same revision reaches the website", () => {
    const saved = applyEditorialRecordSaved(initial(), {
      ...event,
      intendedVisibility: "scheduled",
    });
    expect(saved.groups?.[0]?.records[0]?.changesPending).toBe(true);
    const live = applyEditorialRecordSaved(saved, {
      ...event,
      changesPending: false,
      intendedVisibility: "scheduled",
      publishedAt: "2026-09-12T02:00:00Z",
    });
    const liveRow = live.groups?.[0]?.records[0];
    // A scheduled post is not on the site yet, so its publish is not a
    // Published time.
    expect(liveRow).toMatchObject({
      changesPending: false,
      status: "scheduled",
      publishedUpdated: { at: "2026-09-12T02:00:00.000Z", source: "hidden" },
      updated: { at: "2026-09-12T02:00:00.000Z", source: "hidden" },
    });
    expect(live.searchEntries?.[0]?.currentFact).toBe("scheduled");
    // An older revision going live never replaces a newer saved row.
    const newer = applyEditorialRecordSaved(saved, { ...event, revision: 6 });
    expect(
      applyEditorialRecordSaved(newer, {
        ...event,
        changesPending: false,
        publishedAt: "2026-09-12T02:00:00Z",
      }),
    ).toBe(newer);
    // A published event can never claim pending changes.
    expect(
      parseEditorialRecordSaved({
        ...event,
        publishedAt: "2026-09-12T02:00:00Z",
      }),
    ).toBeNull();
  });

  it("inserts a created writing draft once, with its group count and palette entry", () => {
    const view = createInventoryView(
      [
        { name: "pages", href: "/content?group=pages", records: [row] },
        { name: "work", href: "/content?group=work", records: [] },
        { name: "writing", href: "/content?group=writing", records: [row] },
      ],
      [search],
    );
    const created = {
      record: { kind: "writing" as const, id: "fresh-draft" },
      title: "Fresh draft",
      summary: "",
      revision: 1,
      updatedAt: "2026-09-12T03:00:00Z",
    };
    const next = applyEditorialRecordCreated(view, created);
    expect(next.groups?.map((group) => group.records.length)).toEqual([
      2, 0, 2,
    ]);
    expect(next.groups?.[2]?.records[1]).toMatchObject({
      href: "/content/writing/fresh-draft",
      title: "Fresh draft",
      status: "draft",
      changesPending: true,
      privateRevision: 1,
      updated: { at: "2026-09-12T03:00:00.000Z", source: "private" },
    });
    expect(next.searchEntries?.at(-1)).toMatchObject({
      id: "content:writing:fresh-draft",
      label: "Fresh draft",
      href: "/content/writing/fresh-draft",
      currentFact: "draft; changes pending",
    });
    const again = applyEditorialRecordCreated(next, created);
    expect(again.groups?.map((group) => group.records.length)).toEqual([
      2, 0, 2,
    ]);
    expect(again.searchEntries).toHaveLength(2);
  });

  it("rejects created events for anything but a valid private article or project", () => {
    const created = {
      record: { kind: "writing", id: "fresh-draft" },
      title: "Fresh draft",
      summary: "",
      revision: 1,
      updatedAt: "2026-09-12T03:00:00Z",
    };
    expect(parseEditorialRecordCreated(created)).not.toBeNull();
    for (const bad of [
      { ...created, record: { kind: "page", id: "home" } },
      { ...created, record: { kind: "writing", id: "../escape" } },
      { ...created, title: " " },
      { ...created, revision: 0 },
      {
        ...created,
        source: "---\ntitle: x\n---",
        publishedAt: "2026-09-12T03:00:00Z",
      },
      null,
    ])
      expect(parseEditorialRecordCreated(bad)).toBeNull();
  });
});

it("inserts newly created projects into Projects and overview with a private editor link", () => {
  const initial = createInventoryView(
    [
      { name: "pages", href: "/content", records: [] },
      { name: "work", href: "/content?group=work", records: [] },
      { name: "writing", href: "/content?group=writing", records: [] },
      { name: "recent", href: "/content/recent", records: [] },
    ],
    [],
  );
  const created = {
    record: { kind: "work", id: "new-project" },
    title: "New project",
    summary: "",
    revision: 1,
    updatedAt: "2026-09-12T03:00:00Z",
  };
  const result = applyEditorialRecordCreated(initial, created);
  expect(result.groups?.map((group) => group.records.length)).toEqual([
    1, 1, 0, 1,
  ]);
  expect(result.groups?.[1]?.records[0]).toMatchObject({
    collection: "projects",
    href: "/content/projects/new-project",
    intendedVisibility: "hidden",
    status: "draft",
  });
  expect(result.searchEntries?.[0]).toMatchObject({
    kind: "projects",
    href: "/content/projects/new-project",
  });
  expect(
    applyEditorialRecordCreated(result, created).groups?.[1]?.records,
  ).toHaveLength(1);
});

it.each(["published", "draft"])(
  "relays confirmed %s visibility while newer private changes remain pending",
  (visibility) => {
    const saved = applyEditorialRecordSaved(initial(), {
      ...event,
      revision: 6,
      intendedVisibility: visibility === "draft" ? "published" : "draft",
    });
    const next = applyEditorialRecordSaved(saved, {
      ...event,
      revision: 6,
      intendedVisibility: visibility === "draft" ? "published" : "draft",
      publishedVisibility: visibility,
      publishedAt: "2026-09-12T02:00:00Z",
    });
    expect(next.groups![0].records[0]).toMatchObject({
      status: visibility,
      privateRevision: 6,
      changesPending: true,
      publishedUpdated: {
        at: "2026-09-12T02:00:00.000Z",
        source: visibility === "draft" ? "hidden" : "cms",
      },
      updated: { source: "private" },
    });
    expect(next.searchEntries![0].currentFact).toBe(
      `${visibility}; changes pending`,
    );
    expect(
      parseEditorialRecordSaved({ ...event, publishedVisibility: visibility }),
    ).toBeNull();
  },
);

it("relays logo saves and removals to inventory and search without stale revision overwrite", () => {
  const href = "/content/projects/demo";
  const before = createInventoryView(
    [
      {
        name: "work",
        href: "/content/projects",
        records: [{ ...row, id: "demo", collection: "projects", href }],
      },
    ],
    [{ ...search, id: "content:projects:demo", kind: "projects", href }],
  );
  const saved = {
    ...event,
    record: { kind: "work" as const, id: "demo" },
    projectIdentity: {
      logo_src: "/images/brand/new.png",
      logo_tone: "adaptive" as const,
    },
  };
  const updated = applyEditorialRecordSaved(before, saved);
  expect(updated.groups![0].records[0].projectIdentity).toEqual(
    saved.projectIdentity,
  );
  expect(updated.searchEntries![0].projectIdentity).toEqual(
    saved.projectIdentity,
  );
  const removed = applyEditorialRecordSaved(updated, {
    ...saved,
    revision: 6,
    projectIdentity: {},
  });
  expect(removed.groups![0].records[0].projectIdentity).not.toHaveProperty(
    "logo_src",
  );
  expect(applyEditorialRecordSaved(removed, saved)).toBe(removed);
});

it("moves a record deleted in another tab out of search, and back when restored", () => {
  const deleted = applyEditorialRecordSaved(initial(), {
    ...event,
    changesPending: false,
    deleted: true,
  });
  expect(deleted.groups![0]!.records[0]).toMatchObject({
    status: "deleted",
    changesPending: false,
    privateRevision: 5,
  });
  expect(deleted.searchEntries).toEqual([]);
  const restored = applyEditorialRecordSaved(deleted, {
    ...event,
    revision: 6,
  });
  expect(restored.groups![0]!.records[0]!.status).toBe("draft");
  expect(restored.searchEntries).toHaveLength(1);
  expect(restored.searchEntries![0]!.label).toBe("New");
});

it("lists a restored record in search on a page opened while it was deleted", () => {
  const opened = createInventoryView(
    [
      {
        name: "writing",
        href: "/content?group=writing",
        records: [{ ...row, status: "deleted", changesPending: false }],
      },
    ],
    [],
  );
  const restored = applyEditorialRecordSaved(opened, event);
  expect(restored.searchEntries).toMatchObject([
    { label: "New", href: row.href, currentFact: "draft; changes pending" },
  ]);
});
