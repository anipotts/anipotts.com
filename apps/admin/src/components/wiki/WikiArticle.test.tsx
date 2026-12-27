// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../fixtures/wiki_v1.synthetic.json";
import {
  createFixtureWikiReader,
  type WikiFixture,
  type WikiReader,
} from "../../lib/private-reader-wiki";
import { setHidePrivate } from "../../lib/hide-private";
import { WikiView } from "./WikiView";

const robin = "robin-example";
const secret = "stands in for private text";
const sample = (): WikiFixture =>
  structuredClone(fixture) as unknown as WikiFixture;

let root: Root;
let host: HTMLElement;
const settle = async () => {
  for (let i = 0; i < 20; i++) await act(async () => Promise.resolve());
};
const open = async (
  slug: string,
  reader: WikiReader = createFixtureWikiReader(sample()),
) => {
  await act(async () =>
    root.render(
      <WikiView
        reader={reader}
        route={{ view: "knowledge", id: slug, kind: null }}
        navigate={() => {}}
        failureTitle={() => "No reply"}
      />,
    ),
  );
  await settle();
};
const all = (selector: string) => [
  ...host.querySelectorAll<HTMLElement>(selector),
];
const button = (text: string, within: string) =>
  all(`${within} button`).find((node) => node.textContent?.includes(text))!;
const click = async (node: HTMLElement) => {
  await act(async () => node.click());
  await settle();
};
const hidePrivate = async (on: boolean) => {
  await act(async () => setHidePrivate(on));
  await settle();
};
const pointer = (node: HTMLElement, type: string, pointerType = "mouse") =>
  act(async () => {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    node.dispatchEvent(event);
  });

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
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setHidePrivate(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("an article", () => {
  it("draws the page with matching citations, references and contents", async () => {
    await open(robin);
    expect(all("h1").map((node) => node.textContent)).toEqual([
      "Robin Example",
    ]);
    expect(document.activeElement).toBe(host.querySelector("h1"));
    // Every link inside the page lands on something that is there.
    const inside = all('.wiki-article a[href^="#"]');
    expect(inside.length).toBeGreaterThan(20);
    for (const link of inside)
      expect(
        document.getElementById(link.getAttribute("href")!.slice(1)),
        link.outerHTML,
      ).not.toBeNull();
    const ids = all("[id]").map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(all(".wiki-article-cite")[1]!.textContent).toBe("[2]");
  });

  it("leaves the search field focused when the article arrives", async () => {
    const reader = createFixtureWikiReader(sample());
    let arrive = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    await open(robin, {
      ...reader,
      page: async (...args) => {
        await held;
        return reader.page(...args);
      },
    });
    // The first landing is over once its timer has run.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const search = host.querySelector<HTMLInputElement>("input")!;
    search.focus();
    await act(async () => arrive());
    await settle();
    expect(host.querySelector(".wiki-article-lead p")).not.toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it("shows a private section until Hide private is on", async () => {
    await open(robin);
    expect(host.innerHTML).toContain(secret);
    expect(host.querySelector("#jordan")).not.toBeNull();
    await hidePrivate(true);
    expect(host.innerHTML).not.toContain(secret);
    expect(host.querySelector("#friends-and-family")).not.toBeNull();
    expect(host.querySelector("#jordan")).toBeNull();
    const line = host.querySelector(
      '.wiki-article-contents a[href="#friends-and-family"]',
    )!;
    expect(line.querySelector('[aria-label="Private section"]')).not.toBeNull();
    expect(host.textContent).toContain("Private section, hidden");
    await hidePrivate(false);
    expect(host.innerHTML).toContain(secret);
  });

  it("hides sources and events that only private text has", async () => {
    const wiki = sample();
    const page = wiki.pages[robin] as {
      body: string;
      references: { id: string; title: string }[];
      timeline: { text: string; tier: string }[];
    };
    page.references.push({
      ...page.references[0]!,
      id: "hush",
      title: "Covered source title",
    });
    page.body = page.body.replace("until it is revealed.", "$&[^hush]");
    page.timeline[0] = { ...page.timeline[0]!, tier: "intimate" };
    setHidePrivate(true);
    await open(robin, createFixtureWikiReader(wiki));
    expect(host.innerHTML).not.toContain("Covered source title");
    expect(host.textContent).toContain("Private source");
    expect(host.textContent).toContain("1 private event left out");
    await hidePrivate(false);
    expect(host.textContent).toContain("Covered source title");
    expect(host.textContent).not.toContain("left out");
  });

  it("never reads a hidden article", async () => {
    setHidePrivate(true);
    const reader = createFixtureWikiReader(sample());
    const read = vi.spyOn(reader, "page");
    await open("jordan-placeholder", reader);
    expect(read).not.toHaveBeenCalled();
    expect(host.querySelector("h1")!.textContent).toBe("Jordan Placeholder");
    expect(host.textContent).toContain("Private article");
    expect(host.textContent).not.toContain("Synthetic friend");
    await hidePrivate(false);
    expect(read).toHaveBeenCalledOnce();
    expect(host.querySelector(".wiki-article-lead")).not.toBeNull();
  });

  it("previews a link on hover, never on touch", async () => {
    await open(robin);
    vi.useFakeTimers();
    const card = () => document.querySelector(".wiki-article-card");
    const link = host.querySelector<HTMLElement>(
      '.wiki-article-lead a[href="/wiki/garden-planner"]',
    )!;
    await pointer(link, "pointerover", "touch");
    await act(async () => vi.advanceTimersByTime(1000));
    expect(card()).toBeNull();
    await pointer(link, "pointerover");
    await act(async () => vi.advanceTimersByTime(300));
    expect(card()!.textContent).toContain("Shared planting plan");
    expect(link.getAttribute("aria-describedby")).toBe(card()!.id);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(card()).toBeNull();
  });

  it("says only that a hidden article is private in its preview", async () => {
    setHidePrivate(true);
    const wiki = sample();
    const { articles } = wiki.index as {
      articles: { slug: string; tier: string }[];
    };
    articles.find(({ slug }) => slug === "garden-planner")!.tier = "intimate";
    await open(robin, createFixtureWikiReader(wiki));
    vi.useFakeTimers();
    const link = host.querySelector<HTMLElement>(
      '.wiki-article-lead a[href="/wiki/garden-planner"]',
    )!;
    await pointer(link, "pointerover");
    await act(async () => vi.advanceTimersByTime(300));
    expect(document.querySelector(".wiki-article-card")!.textContent).toBe(
      "Private article",
    );
  });

  it("shows history and what links here, without hidden articles", async () => {
    setHidePrivate(true);
    await open(robin);
    const tab = (name: string) =>
      all('[role="tab"]').find((node) => node.textContent?.includes(name))!;
    await click(tab("History"));
    expect(host.textContent).toContain("Rewrite early life");
    expect(host.textContent).toContain("Added +41Removed −22");
    await click(tab("What links here"));
    expect(host.textContent).toContain("Corner Cafe");
    expect(host.textContent).not.toContain("Jordan Placeholder");
    expect(host.textContent).toContain("1 private article left out");
  });

  it("offers ways on from a name with no article", async () => {
    await open("harbor-library");
    expect(host.querySelector("h1")!.textContent).toBe("Harbor library");
    expect(host.textContent).toContain("No article yet");
    expect(host.textContent).toContain("Harbor College");
  });

  it("reads again after a failure", async () => {
    const reader = createFixtureWikiReader(sample());
    vi.spyOn(reader, "page").mockRejectedValueOnce(new Error("offline"));
    await open(robin, reader);
    expect(host.textContent).toContain("Could not load this article");
    await click(button("Try again", ".wiki-article"));
    expect(host.querySelector(".wiki-article-lead")).not.toBeNull();
  });

  it("lands on the section in the address", async () => {
    window.history.replaceState(null, "", `/wiki/${robin}#jordan`);
    setHidePrivate(true);
    await open(robin);
    // The section is hidden, so the page stops at the heading around it.
    expect(window.location.hash).toBe("#friends-and-family");
  });
});
