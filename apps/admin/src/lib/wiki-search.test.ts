import { describe, expect, it } from "vitest";
import type { WikiHit, WikiSummary, WikiTier } from "./private-reader-wiki";
import {
  connectWikiResults,
  exactWikiTitle,
  foldWiki,
  markWikiWords,
  matchWikiEvents,
  matchWikiTitles,
  mergeWikiResults,
  wikiKeywords,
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

describe("a question", () => {
  it("keeps the words it is about, or all of them when none are left", () => {
    expect(wikiKeywords("who helped with the garden")).toBe("helped garden");
    expect(wikiKeywords(" trips in 2024 ")).toBe("trips 2024");
    expect(wikiKeywords("The Who")).toBe("The Who");
  });

  it("finds what results share, the least general first", () => {
    const bed = article("bed", "Bed", { links: ["dana", "robin", "2025"] });
    const pots = article("pots", "Pots", { links: ["robin", "2025"] });
    const dana = article("dana", "Dana", { links: ["pots"] });
    const robin = article("robin", "Robin", { links: ["a", "b", "c"] });
    const year = article("2025", "2025", { kind: "era" });
    const alone = article("alone", "Alone", { links: ["bed"] });
    expect(
      connectWikiResults(
        [bed, pots],
        [bed, pots, robin, dana, year, alone],
      ).map(({ article: { slug }, count }) => [slug, count]),
    ).toEqual([
      ["dana", 2],
      ["robin", 2],
    ]);
  });

  it("finds dated events by their words and their date, newest first", () => {
    const event = (at: string, text: string) => ({
      at,
      text,
      tier: "open" as const,
      slug: "garden",
    });
    const events = [
      event("2024-05", "First [[garden|garden]] trip"),
      event("2025-06-01", "Second garden trip"),
      event("2025-06-01", "Second garden trip"),
      event("2025-07", "Garden closed"),
    ];
    const found = (query: string) =>
      matchWikiEvents(events, query).map(({ at }) => at);
    expect(found("garden trip")).toEqual(["2025-06-01", "2024-05"]);
    expect(found("garden 2024")).toEqual(["2024-05"]);
    expect(found("")).toEqual([]);
  });
});
