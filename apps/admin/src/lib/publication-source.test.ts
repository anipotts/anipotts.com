import { expect, it } from "vitest";
import {
  parseEditorialSource,
  validateEditorialSource,
} from "@anipotts/content/editorial/source";
import { newProjectSource } from "./project-draft";
import { previewableSource, publicationSource } from "./publication-source";

const writing = { kind: "writing", id: "example" } as const;
const source = (fields: string) =>
  `---\ntitle: example\nsummary: context\n${fields}\n---\noriginal body\n`;

it("makes a draft visible and dates it, leaving the text alone", () => {
  const draft = source("status: draft");
  const result = publicationSource(
    writing,
    draft,
    new Date("2026-09-20T20:00:00Z"),
  );
  const parsed = parseEditorialSource(result);
  expect(parsed.data).toMatchObject({
    status: "published",
    published_at: "2026-09-20T20:00:00.000Z",
  });
  expect(parsed.body).toBe(parseEditorialSource(draft).body);
  // Publishing again changes nothing, the date included.
  expect(publicationSource(writing, result, new Date("2026-10-01"))).toBe(
    result,
  );
});

it("keeps a date the author chose", () => {
  expect(
    publicationSource(
      writing,
      source("status: draft\npublished_at: 2026-01-01"),
    ),
  ).toContain("published_at: 2026-01-01");
});

it("lists a hidden project and leaves everything else as it is", () => {
  const project = { kind: "work", id: "example" } as const;
  expect(
    parseEditorialSource(
      publicationSource(project, source("public_state: hidden")),
    ).data,
  ).toMatchObject({ public_state: "listed" });
  for (const [record, text] of [
    [project, source("public_state: featured")],
    [writing, source("status: scheduled")],
    [{ kind: "page", id: "home" }, source("status: draft")],
  ] as const)
    expect(publicationSource(record, text)).toBe(text);
});

it("leaves out project parts nobody wrote in, and keeps the rest", () => {
  const project = { kind: "work", id: "example" } as const;
  const text = `---
public_state: listed
story:
  - { title: "", paragraphs: [""] }
  - { title: Kept, paragraphs: ["", "Written", " "] }
  - { title: Needs words, paragraphs: [""] }
  - { title: "", paragraphs: [""], media: { kind: image, src: /a.png, alt: a } }
technical:
  - { title: "", content: "" }
roadmap:
  - { text: "", status: planned }
  - { text: Ship, status: done }
---
`;
  const data = parseEditorialSource(publicationSource(project, text)).data;
  expect(data).toMatchObject({
    story: [
      { title: "Kept", paragraphs: ["Written"] },
      { title: "Needs words", paragraphs: [""] },
      { title: "", paragraphs: [""], media: { src: "/a.png" } },
    ],
    technical: [],
    roadmap: [{ text: "Ship", status: "done" }],
  });
});

it("lets a draft be previewed before its summary is written", () => {
  const project = { kind: "work", id: "fresh" } as const;
  const draft = newProjectSource("fresh", "Fresh");
  expect(validateEditorialSource(project, draft).success).toBe(false);
  expect(
    validateEditorialSource(project, previewableSource(project, draft)).success,
  ).toBe(true);
  // Publishing still asks for it.
  expect(
    validateEditorialSource(project, publicationSource(project, draft)).success,
  ).toBe(false);
});
