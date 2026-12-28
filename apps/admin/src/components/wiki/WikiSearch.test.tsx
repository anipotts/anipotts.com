// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../fixtures/wiki_v1.synthetic.json";
import {
  createFixtureWikiReader,
  type WikiHit,
  type WikiReader,
} from "../../lib/private-reader-wiki";
import { handSearch } from "../../lib/search-handoff";
import { WikiContext, type Wiki } from "./context";
import { WikiSearch, WikiSearchBox } from "./WikiSearch";
import { timelineYears } from "./WikiTimeline";

let root: Root;
let host: HTMLElement;
let wiki: Wiki;
const navigate = vi.fn();
const search = vi.fn<WikiReader["search"]>();

const hit = (more: Partial<WikiHit>): WikiHit => ({
  slug: "pottery",
  title: "Pottery",
  section: null,
  tier: "open",
  snippet: "A planner for glazes",
  ...more,
});
const draw = (page: boolean) =>
  act(async () =>
    root.render(
      <WikiContext.Provider value={wiki}>
        <WikiSearchBox />
        {page && <WikiSearch />}
      </WikiContext.Provider>,
    ),
  );
const input = () => host.querySelector<HTMLInputElement>("[role=combobox]")!;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (key: string, target: Element = input()) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  search.mockReset().mockResolvedValue([]);
  navigate.mockReset();
  const reader = { ...createFixtureWikiReader(fixture), search };
  const index = await reader.index();
  const open = index.articles.filter(({ tier }) => tier !== "intimate");
  wiki = {
    index,
    bySlug: new Map(index.articles.map((item) => [item.slug, item])),
    reader,
    navigate,
    revealed: false,
    articles: open,
    events: index.events,
    latest: new Map(),
    shows: (tier) => tier !== "intimate",
    pendingAnchor: { current: null },
    list: {
      current: {
        kinds: new Set(),
        year: null,
        sort: { key: "title", direction: "asc" },
      },
    },
  };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("wiki search box", () => {
  it("focuses on slash, moves with arrows and opens the highlighted match", async () => {
    await draw(false);
    await press("/", document.body);
    expect(document.activeElement).toBe(input());
    await type("planner");
    expect(input().getAttribute("aria-expanded")).toBe("true");
    await press("ArrowDown");
    const active = document.getElementById(
      input().getAttribute("aria-activedescendant")!,
    )!;
    expect(active.getAttribute("aria-selected")).toBe("true");
    expect(active.textContent).toContain("Garden planner");
    await press("Enter");
    expect(navigate).toHaveBeenCalledWith("/wiki/garden-planner");
    expect(input().value).toBe("");
  });

  it("opens an exact title, and otherwise takes the words to the search page", async () => {
    await draw(false);
    await type("garden PLANNER");
    await press("Enter");
    expect(navigate).toHaveBeenLastCalledWith("/wiki/garden-planner");
    await type("plan");
    await press("Enter");
    expect(navigate).toHaveBeenLastCalledWith("/wiki/special:search");
    expect(JSON.stringify(navigate.mock.calls)).not.toMatch(/plan"/);
  });

  it("closes on Escape, then clears", async () => {
    await draw(false);
    await type("garden");
    await press("Escape");
    expect(host.querySelector("[role=listbox]")).toBeNull();
    expect(input().value).toBe("garden");
    await press("Escape");
    expect(input().value).toBe("");
  });
});

describe("wiki search page", () => {
  it("asks once typing pauses, joins hits and never names a covered one", async () => {
    search.mockResolvedValue([
      hit({ section: "Glazes and kilns" }),
      hit({ tier: "intimate", snippet: "covered planner words" }),
    ]);
    await draw(true);
    await type("plan");
    await wait(100);
    await type("  planner ");
    await wait(300);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![0]).toBe("planner");
    expect(host.textContent).toContain("1 match in private text hidden");
    expect(host.innerHTML).not.toContain("covered planner words");
    expect(host.querySelector("mark")?.textContent?.toLowerCase()).toBe(
      "planner",
    );
    expect(
      host.querySelector('a[href="/wiki/pottery#glazes-and-kilns"]'),
    ).not.toBeNull();
    expect(window.location.href).not.toContain("planner");
  });

  it("reads a question by the words it is about", async () => {
    await draw(true);
    await type("what was the garden planner");
    await wait(300);
    expect(search.mock.calls[0]![0]).toBe("garden planner");
    expect(host.querySelector("[data-row-link]")!.textContent).toBe(
      "Garden planner",
    );
  });

  it("keeps the page's words for the way back, and forgets them on leaving", async () => {
    await draw(true);
    await type("garden");
    await draw(false);
    expect(input().value).toBe("");
    await draw(true);
    expect(input().value).toBe("garden");
    await act(async () => root.unmount());
    root = createRoot(host);
    await draw(true);
    expect(input().value).toBe("");
  });

  it("still answers from titles when the full text fails", async () => {
    search.mockRejectedValue(new Error("synthetic"));
    await draw(true);
    await type("garden");
    await wait(300);
    expect(host.textContent).toContain("titles only");
    expect(host.textContent).toContain("Garden planner");
  });
});

describe("timeline order", () => {
  it("puts what has no month or day first, and joins one event's articles", () => {
    const event = (at: string, slug = "pottery", text = at) => ({
      at,
      text,
      slug,
      tier: "open" as const,
    });
    const events = [
      event("2019-09-14"),
      event("2019"),
      event("2019-09"),
      event("2018-01-02"),
      event("2019-09-14", "garden-planner", "2019-09-14"),
    ];
    const flat = (order: "newest" | "oldest") =>
      timelineYears(events, wiki.bySlug, new Set(), order).flatMap(
        ({ months }) =>
          months.flatMap(({ moments }) => moments.map(({ at }) => at)),
      );
    expect(flat("newest")).toEqual([
      "2019",
      "2019-09",
      "2019-09-14",
      "2018-01-02",
    ]);
    expect(flat("oldest")[0]).toBe("2018-01-02");
    const [year] = timelineYears(events, wiki.bySlug, new Set(), "newest");
    expect(year!.months.at(-1)!.moments.at(-1)!.articles).toHaveLength(2);
  });
});

describe("words from global search", () => {
  it("are searched when the page opens and while it is open", async () => {
    handSearch("wiki", "glazes");
    await draw(true);
    await wait(300);
    expect(input().value).toBe("glazes");
    expect(search.mock.calls.map(([words]) => words)).toEqual(["glazes"]);
    await act(async () => handSearch("wiki", "weather"));
    await wait(300);
    expect(input().value).toBe("weather");
    expect(search.mock.calls.map(([words]) => words)).toEqual([
      "glazes",
      "weather",
    ]);
  });
});
