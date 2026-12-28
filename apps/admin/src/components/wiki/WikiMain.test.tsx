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
  linkCounts,
  linkedLine,
  latestEvents,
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

describe("the day", () => {
  it("changes the day at midnight in New York", () => {
    expect(easternDay("2026-12-26T04:59:00Z")).toBe("2026-12-25");
    expect(easternDay("2026-12-26T05:00:00Z")).toBe("2026-12-26");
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

  it("dates an article by the last thing that happened, not one still ahead", () => {
    const latest = latestEvents(
      [
        event("2023-08-15", "friend"),
        event("2022-11-29", "friend"),
        event("2026-12", "job"),
        event("2027-01-04", "job"),
        event("2027", "trip"),
      ],
      "2026-12-28",
    );
    expect([...latest].map(([slug, { at }]) => [slug, at])).toEqual([
      ["friend", "2023-08-15"],
      ["job", "2026-12"],
    ]);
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
  await act(async () => setHidePrivate(false));
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the pages", () => {
  const rows = () =>
    [...host.querySelectorAll(".wiki-dir-index [data-row-link]")].map(
      (link) => link.textContent,
    );

  it("opens on every article, with what happened lately above them", async () => {
    await draw(null);
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(
      [...host.querySelectorAll("h2")].map((title) => title.textContent),
    ).toEqual(["Happened lately", "All articles"]);
    expect(rows()).toHaveLength(fixture.index.articles.length);
  });

  it("ignores when an article was edited", async () => {
    const lately = () =>
      [...host.querySelector("section")!.querySelectorAll("tbody tr")].map(
        (row) => row.textContent,
      );
    await draw(null);
    const before = lately();
    expect(before[0]).toContain("The September revision added a watering rota");
    const wiki = structuredClone(fixture);
    for (const article of wiki.index.articles)
      article.updated_at = "2026-12-28T00:00:00Z";
    for (const change of wiki.index.recent) change.at = "2026-12-28T00:00:00Z";
    wiki.index.recent.reverse();
    await act(async () => root.unmount());
    root = createRoot(host);
    await draw(null, wiki);
    expect(lately()).toEqual(before);
    expect(host.textContent).not.toContain("Dec 28, 2026");
  });

  it("says what happened in words, without the marks of a link", async () => {
    const wiki = structuredClone(fixture);
    for (const event of wiki.index.events)
      event.text = `Met [[harbor-college|Harbor **College**]]: ${event.text}`;
    await draw(null, wiki);
    const lately = host.querySelector("section")!.textContent;
    expect(lately).toContain("Met Harbor");
    expect(lately).not.toMatch(/\[\[|\]\]/);
  });

  it("narrows the list to a year, and keeps it on the way back", async () => {
    await draw(null);
    const year = () =>
      host.querySelector<HTMLButtonElement>('button[aria-label^="2019,"]')!;
    await act(async () => year().click());
    expect(year().getAttribute("aria-pressed")).toBe("true");
    expect(rows()).toContain("Harbor College");
    expect(rows()).not.toContain("Garden planner");
    expect(host.textContent).toContain("Articles from 2019");
    expect(host.textContent).not.toContain("Happened lately");
    await draw("harbor-college");
    await draw(null);
    expect(year().getAttribute("aria-pressed")).toBe("true");
    await act(async () => year().click());
    expect(rows()).toHaveLength(fixture.index.articles.length);
  });

  it("shows every article when hiding private takes the picked year away", async () => {
    // The one event of 2024 is private.
    await draw(null);
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label^="2024,"]')!
        .click(),
    );
    expect(host.textContent).toContain("Articles from 2024");
    await act(async () => setHidePrivate(true));
    expect(host.textContent).toContain("All articles");
    expect(rows().length).toBeGreaterThan(1);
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
    expect(host.querySelectorAll(".wiki-dir section")).toHaveLength(0);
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
