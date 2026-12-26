import { readFileSync } from "node:fs";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import { parseEditorialSource } from "@anipotts/content/editorial/source";
import { expect, it } from "vitest";
import { fieldKey, readDraftFields, requiredField } from "./draft-fields";
import { newWritingSource } from "./writing-draft";

const writing = { kind: "writing", id: "post" } as const;
const home = { kind: "page", id: "home" } as const;
const read = (record: EditorialRecord, source: string) =>
  readDraftFields(record, source, parseEditorialSource(source));
const homeSource = readFileSync(
  new URL("../../../../content/public/pages/home.md", import.meta.url),
  "utf8",
);

it("reads each field's text and the problems with it", () => {
  const draft = read(writing, newWritingSource("A title") + "Body.");
  expect(draft.fields.map(fieldKey)).toEqual(["title", "summary", "opening"]);
  expect(draft.values[0]).toBe("A title");
  expect(draft.body.trim()).toBe("Body.");
  expect(draft.parseable).toBe(true);
  expect(draft.valid).toBe(false);
  expect(draft.errors.get("summary")).toBe(requiredField);
  // A draft that is not marked published would hide the piece.
  expect(draft.unsupportedPublication).toBe(true);
});

it("keeps the fields but marks unreadable source", () => {
  const draft = readDraftFields(writing, "---\ntitle: [", null);
  expect(draft.fields.map(fieldKey)).toEqual(["title", "summary", "opening"]);
  expect(draft).toMatchObject({ parseable: false, valid: false, values: [] });
});

it("uses a valid slug as the address and ignores an unusable one", () => {
  const withSlug = (slug: string) =>
    read(
      writing,
      newWritingSource("A title").replace("---\n", `---\nslug: "${slug}"\n`),
    ).destinationId;
  expect(withSlug("new-address")).toBe("new-address");
  expect(withSlug("Not An Address")).toBe("post");
});

it("reads a homepage intro that still names its mentions separately", () => {
  // A list in the document is a YAML node; reading it as one used to make a
  // valid homepage look incomplete.
  const draft = read(home, homeSource);
  expect(homeSource).toContain("mention_keys:");
  expect(draft.valid).toBe(true);
  expect([...draft.errors]).toEqual([]);
});

it("tells a missing homepage selection from a malformed one", () => {
  const draft = read(home, homeSource);
  expect(draft.valid).toBe(true);
  expect(Array.isArray(draft.homepageWritingSlugs)).toBe(true);
  const { document } = parseEditorialSource(homeSource);
  const withSelection = (value: unknown) => {
    const copy = document.clone();
    const path = ["sections", "latest_thoughts", "writing_slugs"];
    if (value === undefined) copy.deleteIn(path);
    else copy.setIn(path, value);
    return read(home, `---\n${copy.toString()}---\n`).homepageWritingSlugs;
  };
  expect(withSelection(undefined)).toEqual([]);
  expect(withSelection(["a", "b"])).toEqual(["a", "b"]);
  expect(withSelection([1])).toBeNull();
  expect(withSelection("a")).toBeNull();
});
