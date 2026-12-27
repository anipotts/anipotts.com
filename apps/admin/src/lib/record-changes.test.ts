import { expect, it } from "vitest";
import type { Draft } from "../editorial/draft-store";
import { clearedSource } from "./clear-record";
import { editSessions } from "./edit-history";
import { publicationGaps } from "./publication-gaps";
import { recordChanges } from "./record-changes";
import { parseEditorialSource } from "@anipotts/content/editorial/source";

const writing = { kind: "writing", id: "example" } as const;
const work = { kind: "work", id: "example" } as const;
const source = (fields: string, body = "The body.") =>
  `---\n${fields}\n---\n${body}\n`;

it("names what changed the way the editor does", () => {
  const before = source("title: Old\nsummary: Same\nstatus: draft");
  const after = source(
    "title: New\nsummary: Same\nstatus: draft",
    "Another body.",
  );
  expect(recordChanges(writing, before, after)).toEqual([
    { label: "Title", before: "Old", after: "New" },
    { label: "Text", before: "The body.", after: "Another body." },
  ]);
  expect(recordChanges(writing, before, before)).toEqual([]);
  // Text that cannot be read has no differences to name.
  expect(recordChanges(writing, before, "---\ntitle: [\n---\n")).toEqual([]);
});

it("leaves out what the editor sets by itself, and never shows code", () => {
  const changes = recordChanges(
    work,
    source("title: Same\nstory: []"),
    source(
      "title: Same\nstory:\n  - title: One\n    body_format: rich\nsubtitle_format: rich",
    ),
  );
  expect(changes).toEqual([
    { label: "Story 1 heading", before: "", after: "One" },
  ]);
});

it("reads many saves back as sittings", () => {
  const minute = 60_000;
  const save = (revision: number, updatedAt: number, title: string) =>
    ({
      revision,
      updatedAt,
      source: source(`title: ${title}`),
    }) as Draft;
  const history = [
    save(4, 100 * minute, "Last"),
    save(3, 95 * minute, "Almost"),
    save(2, 10 * minute, "Early"),
    save(1, 9 * minute, "First"),
  ];
  const [recent, first] = editSessions(writing, history, false);
  expect(recent).toMatchObject({ latest: { revision: 4 }, isFirst: false });
  expect(recent!.changes).toEqual([
    { label: "Title", before: "Early", after: "Last" },
  ]);
  expect(first).toMatchObject({ latest: { revision: 2 }, isFirst: true });
  // With older saves not loaded yet, the oldest shown is not the start.
  expect(editSessions(writing, history, true).at(-1)).toMatchObject({
    isFirst: false,
    changes: null,
  });
});

it("clears what was written and keeps where the record lives", () => {
  const cleared = clearedSource(
    writing,
    source(
      "title: Kept title\nsummary: Gone\nstatus: published\npublished_at: 2026-01-01\ntags: [gone]\nslug: kept-address",
    ),
  );
  const { data, body } = parseEditorialSource(cleared);
  expect(data).toMatchObject({
    title: "Kept title",
    status: "published",
    slug: "kept-address",
    summary: "",
    tags: [],
  });
  expect(body.trim()).toBe("");
  const project = parseEditorialSource(
    clearedSource(
      work,
      source(
        "title: Kept\nsubtitle: Gone\npublic_state: listed\nhomepage_order: 3\ncard_copy: Gone",
      ),
    ),
  ).data as Record<string, unknown>;
  expect(project).toMatchObject({
    title: "Kept",
    public_state: "listed",
    homepage_order: 3,
  });
  expect(JSON.stringify(project)).not.toContain("Gone");
});

it("asks for the text a page cannot go live without", () => {
  expect(publicationGaps(writing, { title: " " })).toEqual(["title"]);
  expect(publicationGaps(work, { title: "Named" })).toEqual([]);
  const home = { kind: "page", id: "home" } as const;
  expect(publicationGaps(home, {})).toEqual(["sections.intro.heading"]);
  expect(
    publicationGaps(home, { sections: { intro: { heading: "Hello" } } }),
  ).toEqual([]);
  expect(publicationGaps({ kind: "page", id: "systems" }, {})).toEqual([]);
});
