import { expect, it } from "vitest";
import {
  parseEditorialSource,
  validateEditorialSource,
} from "@anipotts/content/editorial/source";
import { homepageSchema } from "@anipotts/content/public/pages";
import { featuredCardDefaults } from "@anipotts/content/public/featured-card";
import {
  featuredCardIsShown,
  featuredCardText,
  removeFeaturedLogo,
  setFeaturedLogo,
  showFeaturedCard,
} from "./featured-card";
import { recordChanges } from "./record-changes";

const home = { kind: "page", id: "home" } as const;
const source = `---
sections:
  intro: { visible: true, label: Intro, heading: Hello, subheading: Synthetic summary }
  past_work: { visible: true, label: Work, heading: Work }
  latest_thoughts: { visible: true, label: Writing, heading: Writing }
section_order: [intro, past_work, latest_thoughts]
mentions: {}
custom: retained
---
Synthetic body.
`;
const upload = (letter: string) => `/images/editorial/${letter.repeat(64)}.png`;
const card = (text: string) =>
  (parseEditorialSource(text).data as { featured?: object }).featured;

it("starts from the card the site shows until something is changed", () => {
  const { data } = parseEditorialSource(source);
  expect(featuredCardIsShown(data)).toBe(true);
  expect(featuredCardText(data, "title")).toBe(featuredCardDefaults.title);
  const hidden = showFeaturedCard(source, false);
  expect(card(hidden)).toEqual({ visible: false });
  expect(hidden).toContain("custom: retained");
  expect(validateEditorialSource(home, hidden).success).toBe(true);
  // Malformed drafts still open.
  expect(featuredCardText({ featured: null }, "title")).toBe(
    featuredCardDefaults.title,
  );
});

it("describes a new logo itself, and keeps what was written for the last one", () => {
  const first = setFeaturedLogo(source, upload("a"));
  expect(card(first)).toEqual({
    logo_src: upload("a"),
    logo_alt: featuredCardDefaults.title,
    logo_tone: "default",
  });
  const named = first.replace(
    `logo_alt: ${featuredCardDefaults.title}`,
    "logo_alt: The Paper",
  );
  expect(card(setFeaturedLogo(named, upload("b")))).toMatchObject({
    logo_src: upload("b"),
    logo_alt: "The Paper",
  });
  // After a removal the old words describe nothing.
  expect(
    card(setFeaturedLogo(removeFeaturedLogo(named), upload("c"))),
  ).toMatchObject({ logo_alt: featuredCardDefaults.title });
  expect(() => setFeaturedLogo(source, "https://example.com/a.png")).toThrow(
    "invalid_uploaded_image",
  );
});

it("lets a card go without a logo, text or link, but never a title", () => {
  const parse = (featured: object) =>
    homepageSchema.safeParse({
      ...(parseEditorialSource(source).data as object),
      featured,
    }).success;
  expect(parse({ logo_src: "", copy: "", link_href: "" })).toBe(true);
  expect(parse({ title: "" })).toBe(false);
  expect(parse({ link_href: "javascript:alert(1)" })).toBe(false);
  expect(parse({ logo_src: "https://example.com/a.png" })).toBe(false);
});

it("names its changes, from what the site showed before", () => {
  const after = showFeaturedCard(
    source.replace("custom:", "featured: { title: New card }\ncustom:"),
    false,
  );
  expect(recordChanges(home, source, after)).toEqual([
    {
      label: "Card title",
      before: featuredCardDefaults.title,
      after: "New card",
    },
    { label: "Featured card shown", before: "", after: "No" },
  ]);
});
