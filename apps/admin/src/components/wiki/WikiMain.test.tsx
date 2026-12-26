// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../fixtures/wiki_v1.synthetic.json";
import {
  createFixtureWikiReader,
  type WikiFixture,
  type WikiKind,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import {
  byLetter,
  categoriesOf,
  easternDay,
  erasInOrder,
  eventYears,
  factsFor,
  featuredFor,
  linkCounts,
  linkedLine,
  onThisDay,
  relatedCategories,
} from "../../lib/wiki-front";
import type { KnowledgeRoute } from "../../lib/data-routes";
import { setHidePrivate } from "../../lib/hide-private";
import { WikiView } from "./WikiView";

const article = (
  slug: string,
  rest: Partial<WikiSummary> = {},
): WikiSummary => ({
  slug,
  title: slug,
  kind: "topic",
  tier: "open",
  description: "Made up",
  aliases: [],
  categories: [],
  words: 10,
  updatedAt: "2026-01-01T00:00:00Z",
  featured: false,
  links: [],
  ...rest,
});
const event = (at: string, slug = "one") => ({
  at,
  text: at,
  tier: "open" as const,
  slug,
});

describe("the day's picks", () => {
  it("changes the day at midnight in New York", () => {
    expect(easternDay("2026-12-26T04:59:00Z")).toBe("2026-12-25");
    expect(easternDay("2026-12-26T05:00:00Z")).toBe("2026-12-26");
  });

  it("takes every featured article in turn and never a private one", () => {
    const all = [
      article("a", { featured: true }),
      article("b", { featured: true }),
      article("c", { featured: true, tier: "intimate" }),
      article("d", { words: 900 }),
    ];
    const days = ["2026-05-01", "2026-05-02"].map(
      (day) => featuredFor(all, day)!.slug,
    );
    expect([...days].sort()).toEqual(["a", "b"]);
    expect(featuredFor(all, "2026-05-01")!.slug).toBe(days[0]);
    expect(featuredFor([all[3]!], "2026-05-01")!.slug).toBe("d");
    expect(featuredFor([all[2]!], "2026-05-01")).toBeNull();
  });

  it("adds near days only when the day has few events, across a new year", () => {
    const found = onThisDay(
      [
        event("2020-12-30"),
        event("2024-12-30"),
        event("2022-01-02"),
        event("2022-01-20"),
        event("2022-12"),
      ],
      "2026-12-30",
    );
    expect(found.today.map(({ at }) => at)).toEqual([
      "2024-12-30",
      "2020-12-30",
    ]);
    expect(found.near.map(({ at }) => at)).toEqual(["2022-01-02"]);
    expect(onThisDay([event("2020-12-30")], "2026-06-01")).toEqual({
      today: [],
      near: [],
    });
  });

  it("prefers facts from different articles", () => {
    const fact = (slug: string, text: string) => ({
      slug,
      text,
      tier: "open" as const,
    });
    const facts = [
      fact("a", "that 1?"),
      fact("a", "that 2?"),
      fact("a", "that 3?"),
      fact("b", "that 4?"),
    ];
    const picked = factsFor(facts, "2026-05-01", 2).map(({ slug }) => slug);
    expect(picked.sort()).toEqual(["a", "b"]);
    expect(factsFor(facts, "2026-05-01", 9)).toHaveLength(4);
    expect(factsFor([], "2026-05-01", 3)).toEqual([]);
  });
});

describe("the indexes", () => {
  it("files titles under their letter, past an article and an accent", () => {
    const groups = byLetter([
      article("1", { title: "The garden" }),
      article("2", { title: "Élan" }),
      article("3", { title: "2025" }),
      article("4", { title: "Glass" }),
      article("5", { title: "東京" }),
    ]);
    expect(
      groups.map(({ letter, articles }) => [
        letter,
        articles.map(({ title }) => title),
      ]),
    ).toEqual([
      ["0-9", ["2025"]],
      ["E", ["Élan"]],
      ["G", ["The garden", "Glass"]],
      ["#", ["東京"]],
    ]);
  });

  it("counts an article's links once and ignores links to itself", () => {
    const counts = linkCounts([
      article("a", { links: ["a", "b", "b", "gone"] }),
      article("b", { links: ["a"] }),
    ]);
    expect([...counts]).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
  });

  it("relates categories by the articles they share", () => {
    const categories = categoriesOf([
      article("a", { categories: ["Tools", "Garden", "Rain"] }),
      article("b", { categories: ["Tools", "Garden"] }),
      article("c", { categories: ["Boats"] }),
    ]);
    expect(
      relatedCategories(categories, "tools").map(({ category, shared }) => [
        category.name,
        shared,
      ]),
    ).toEqual([
      ["Garden", 2],
      ["Rain", 1],
    ]);
  });

  it("orders eras by when they happened and keeps quiet years", () => {
    const events = [event("2019-02-03", "school"), event("2021-05", "x")];
    expect(eventYears(events)).toEqual([
      { year: "2019", count: 1 },
      { year: "2020", count: 0 },
      { year: "2021", count: 1 },
    ]);
    expect(
      erasInOrder(
        [
          article("2021", { kind: "era" }),
          article("someday", { kind: "era" }),
          article("school", { kind: "era" }),
        ],
        events,
      ).map(({ article: { slug } }) => slug),
    ).toEqual(["school", "2021", "someday"]);
  });

  it("links an article's name inside a line, or says it is missing", () => {
    expect(linkedLine("Glass broke", "glass", "Glass")).toEqual({
      text: "[[glass|Glass]] broke",
      named: true,
    });
    expect(linkedLine("It broke", "glass", "Glass").named).toBe(false);
    expect(linkedLine("[[glass|It]] broke", "glass", "Glass").named).toBe(true);
  });
});

let root: Root;
let host: HTMLElement;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
async function draw(id: string | null, wiki: unknown = fixture) {
  await act(async () =>
    root.render(
      <WikiView
        reader={createFixtureWikiReader(wiki as WikiFixture)}
        route={{ id, kind: null } as KnowledgeRoute & { kind: WikiKind | null }}
        navigate={() => {}}
        failureTitle={() => "Failed"}
      />,
    ),
  );
  await settle();
}
const press = async (name: string) => {
  const button = [...host.querySelectorAll("button")].find((one) =>
    one.textContent!.includes(name),
  );
  await act(async () => button!.click());
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  window.matchMedia = () =>
    ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the pages", () => {
  it("draws the front page with the day's article read in full", async () => {
    await draw(null);
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector(".wiki-main-lead p")?.textContent).toMatch(
      /^(Garden planner|Robin Example) /,
    );
    expect(host.querySelector(".wiki-main-lead")!.textContent).not.toContain(
      "[^",
    );
  });

  it("lists private articles until Hide private is on", async () => {
    // Prose may name a private article, so this looks at the lists alone.
    for (const id of ["special:all", "portal:person", "category:people"]) {
      await draw(id);
      const listed = () => host.querySelector(".wiki-dir-index")!.textContent!;
      expect(listed()).toContain("Jordan Placeholder");
      await act(async () => setHidePrivate(true));
      expect(listed()).toContain("Robin Example");
      expect(host.innerHTML).not.toContain("Jordan Placeholder");
      expect(host.textContent).toContain("1 private article hidden");
      await act(async () => setHidePrivate(false));
      expect(listed()).toContain("Jordan Placeholder");
    }
  });

  it("leaves out the parts that have nothing to show", async () => {
    await draw(null, {
      pages: {},
      index: {
        ...fixture.index,
        stats: { articles: 0, words: 0, links: 0, references: 0 },
        articles: [],
        events: [],
        facts: [],
        recent: [],
        wanted: [],
      },
    });
    expect(
      host.querySelector(".wiki-main")!.querySelectorAll("section"),
    ).toHaveLength(0);
    expect(host.textContent).toContain("No articles yet");
  });

  it("filters the index by kind", async () => {
    await draw("special:all");
    await press("Places");
    expect(
      [...host.querySelectorAll(".wiki-dir-index [data-row-link]")].map(
        (link) => link.textContent,
      ),
    ).toEqual(["Corner Cafe", "Placeholder Bay"]);
    expect(host.querySelector(".workspace-page-title")!.textContent).toContain(
      "2 of 11 articles",
    );
  });

  it("says when a category does not exist", async () => {
    await draw("category:no-such-thing");
    expect(host.textContent).toContain("No category at this address");
  });
});
