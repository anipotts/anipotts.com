import { describe, expect, it } from "vitest";
import type { WikiHit, WikiSummary, WikiTier } from "./private-reader-wiki";
import {
  exactWikiTitle,
  foldWiki,
  markWikiWords,
  matchWikiTitles,
  mergeWikiResults,
  wikiTitleIndex,
} from "./wiki-search";

const article = (
  slug: string,
  title: string,
  more: Partial<WikiSummary> = {},
): WikiSummary => ({
  slug,
  title,
  kind: "topic",
  tier: "open",
  description: "Synthetic",
  aliases: [],
  categories: [],
  words: 10,
  updatedAt: "2026-12-01T00:00:00Z",
  featured: false,
  links: [],
  ...more,
});
const articles = [
  article("greenhouse", "Greenhouse", { description: "Glass for the garden" }),
  article("garden", "Garden"),
  article("garden-planner", "Garden planner", { aliases: ["Bed rota"] }),
  article("rooftop-garden", "Rooftop garden"),
  article("allotment", "Allotment", { aliases: ["Garden plot"] }),
  article("cafe", "Café Élan"),
];
const index = wikiTitleIndex(articles);
const slugs = (query: string) =>
  matchWikiTitles(index, query).map((match) => match.article.slug);

describe("wiki title search", () => {
  it("ranks exact, prefix, word, other name, then description", () => {
    expect(slugs("garden")).toEqual([
      "garden",
      "garden-planner",
      "rooftop-garden",
      "allotment",
      "greenhouse",
    ]);
  });

  it("ignores case, accents and punctuation", () => {
    expect(foldWiki("  Café-Élan’s ")).toBe("cafe elans");
    expect(slugs("CAFE elan")).toEqual(["cafe"]);
    expect(exactWikiTitle(index, "bed ROTA")?.slug).toBe("garden-planner");
  });

  it("forgives a typo or a swapped pair, but not nonsense", () => {
    expect(slugs("gadren plan")).toEqual(["garden-planner"]);
    expect(slugs("grenhouse")).toEqual(["greenhouse"]);
    expect(slugs("zzzz")).toEqual([]);
    expect(slugs(" . ")).toEqual([]);
  });

  it("marks words where they stand in the original text", () => {
    expect(markWikiWords("Le Café écarté, decaf", "cafe")).toEqual([
      { text: "Le ", hit: false },
      { text: "Café", hit: true },
      { text: " écarté, decaf", hit: false },
    ]);
    expect(markWikiWords("Weiß (a+b)", "(")).toEqual([
      { text: "Weiß (a+b)", hit: false },
    ]);
  });

  it("joins an article's hits and only counts the covered ones", () => {
    const hit = (slug: string, tier: WikiTier, snippet: string): WikiHit => ({
      slug,
      title: slug,
      section: null,
      tier,
      snippet,
    });
    const bySlug = new Map(articles.map((item) => [item.slug, item]));
    const hits = [
      hit("cafe", "open", "garden seats"),
      hit("cafe", "intimate", "garden secret"),
      hit("cafe", "open", "garden seats"),
      hit("nowhere", "open", "garden"),
    ];
    const titles = matchWikiTitles(index, "garden");
    const covered = mergeWikiResults(titles, hits, bySlug, false);
    expect(covered.hidden).toBe(1);
    expect(JSON.stringify(covered)).not.toContain("secret");
    expect(covered.results.map((result) => result.article.slug)).toEqual([
      "garden",
      "garden-planner",
      "rooftop-garden",
      "allotment",
      "cafe",
      "greenhouse",
    ]);
    const open = mergeWikiResults(titles, hits, bySlug, true);
    expect(open.hidden).toBe(0);
    expect(
      open.results.find((result) => result.article.slug === "cafe")?.passages,
    ).toHaveLength(2);
  });
});
