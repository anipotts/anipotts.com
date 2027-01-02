// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XIcon } from "@phosphor-icons/react";
import { AdminSearch } from "./AdminSearch";
import { provideSearchEntries } from "../../lib/admin-search-index";
import { setHidePrivate } from "../../lib/hide-private";
import { takeSearch } from "../../lib/search-handoff";
import * as clientRoutes from "../../lib/client-routes";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let opener: HTMLButtonElement;
let outside: HTMLInputElement;
let root: Root;
let stopRoutes: () => void;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 503 })),
  );
  stopRoutes = clientRoutes.registerClientRoutes({
    handles: (url) => /^\/(data|wiki)\//.test(url.pathname),
    show() {},
  });
  host = document.createElement("div");
  opener = document.createElement("button");
  outside = document.createElement("input");
  document.body.append(opener, outside, host);
  root = createRoot(host);
  await act(async () => root.render(<AdminSearch />));
});
afterEach(() => {
  act(() => root.unmount());
  setHidePrivate(false);
  stopRoutes();
  host.remove();
  opener.remove();
  outside.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const panel = () => document.querySelector<HTMLElement>(".admin-search");
const field = () => panel()!.querySelector("input")!;
async function open() {
  opener.focus();
  await act(async () =>
    document.dispatchEvent(new CustomEvent("admin:search")),
  );
  expect(document.activeElement).toBe(field());
}
async function type(text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function press(
  key: string,
  init: KeyboardEventInit = {},
  target: Element = document.activeElement!,
) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  await act(async () => void target.dispatchEvent(event));
  return event;
}
const options = () => [
  ...panel()!.querySelectorAll<HTMLElement>('[role="option"]'),
];
const labels = () =>
  options().map(
    (option) => option.querySelector(".admin-search-label")!.textContent,
  );
const chosen = () =>
  options().findIndex(
    (option) => option.getAttribute("aria-selected") === "true",
  );
const dark = (run: () => void) => [
  { id: "theme:dark", label: "Dark theme", icon: XIcon, run },
];

it("is no dialog, and gives focus back on Escape", async () => {
  await open();
  expect(document.querySelector("dialog, [aria-modal]")).toBeNull();
  // Escape that cancels a composition stays with the field.
  await press("Escape", { isComposing: true });
  expect(panel()).not.toBeNull();
  await press("Escape");
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("opens with Cmd+K from a field, and closes with it again", async () => {
  outside.focus();
  await press("k", { metaKey: true });
  expect(document.activeElement).toBe(field());
  await press("k", { metaKey: true });
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(outside);
});

it("leaves Cmd+K to rich text and to an open dialog", async () => {
  for (const html of [
    '<div contenteditable="true" tabindex="0"></div>',
    '<div role="dialog"><button></button></div>',
  ]) {
    host.insertAdjacentHTML("beforebegin", html);
    const added = host.previousElementSibling!;
    (added.querySelector("button") ?? (added as HTMLElement)).focus();
    const event = await press("k", { ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(panel()).toBeNull();
    added.remove();
  }
});

it("closes for a click on the page, which still does its work", async () => {
  await open();
  const clicked = vi.fn();
  outside.addEventListener("click", clicked);
  await act(async () => {
    outside.focus();
    outside.click();
    vi.runAllTimers();
  });
  expect(clicked).toHaveBeenCalledOnce();
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(outside);
});

it("distinguishes project decisions from published work", async () => {
  await open();
  for (const [word, href] of [
    ["pickup", "/projects"],
    ["portfolio", "/content/projects"],
    ["projects", "/projects"],
  ] as const) {
    await type(word);
    expect(options()[0]?.getAttribute("href")).toBe(href);
  }
  expect(labels()).toContain("Portfolio");
});

it("clears the words in one click and keeps the field", async () => {
  await open();
  expect(panel()!.querySelector('[aria-label="Clear search"]')).toBeNull();
  await type("nothing like this");
  await act(async () =>
    panel()!
      .querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!
      .click(),
  );
  expect(field().value).toBe("");
  expect(document.activeElement).toBe(field());
});

it("starts on every destination and the actions, with nothing chosen", async () => {
  const run = vi.fn();
  await act(async () => root.render(<AdminSearch actions={dark(run)} />));
  await open();
  expect(labels()).toEqual([
    "Overview",
    "Projects",
    "Career",
    "Pages",
    "Writing",
    "Portfolio",
    "Records",
    "Sources",
    "Health",
    "Status",
    "Activity",
    "Alerts",
    "Dark theme",
  ]);
  expect(chosen()).toBe(-1);
  await press("Enter");
  expect(panel()).not.toBeNull();
  // Up from nothing reaches the last row, down from there the first.
  await press("ArrowUp");
  expect(chosen()).toBe(12);
  await press("ArrowDown");
  expect(chosen()).toBe(0);
  await act(async () => options()[12]!.click());
  expect(run).toHaveBeenCalledOnce();
  expect(panel()).toBeNull();
});

it("finds what the workspaces provide, says what it is, and withdraws it with them", async () => {
  const withdraw = provideSearchEntries("content", [
    {
      id: "content:writing:snap",
      label: "Snapshot notes",
      domain: "content",
      kind: "writing",
      currentFact: "draft",
      source: "content inventory",
      freshness: "current",
      href: "/content/writing/snap",
      keywords: ["snap"],
    },
  ]);
  await open();
  await type("snap");
  expect(labels()).toEqual(["Snapshot notes", "Search records for “snap”"]);
  expect(options()[0]!.querySelector("mark")!.textContent).toBe("Snap");
  expect(options()[0]!.textContent).toContain("Article in Content");
  await act(async () => withdraw());
  expect(labels()).toEqual(["Search records for “snap”"]);
  expect(panel()!.querySelector(".admin-search-none")!.textContent).toMatch(
    /Looking|No matches/,
  );
});

it("names a wiki article by what it is about, then where it lives", async () => {
  const withdraw = provideSearchEntries("wiki", [
    {
      id: "wiki:garden-planner",
      label: "Garden planner",
      domain: "wiki",
      kind: "Project",
      currentFact: "",
      source: "wiki",
      freshness: "current",
      href: "/wiki/garden-planner",
      keywords: [],
    },
  ]);
  await open();
  await type("garden");
  expect(options()[0]!.querySelector(".admin-search-what")!.textContent).toBe(
    "Project in Wiki",
  );
  await act(async () => withdraw());
});

it("opens the best match on Return, within the document", async () => {
  const navigate = vi
    .spyOn(clientRoutes, "clientNavigate")
    .mockReturnValue(true);
  await open();
  await type("recrods");
  expect(labels()[0]).toBe("Records");
  expect(field().getAttribute("aria-activedescendant")).toBe(options()[0]!.id);
  await press("Enter");
  expect(navigate).toHaveBeenCalledWith("/data/records");
  expect(panel()).toBeNull();
});

it("leaves a modified click to the browser", async () => {
  const navigate = vi
    .spyOn(clientRoutes, "clientNavigate")
    .mockReturnValue(true);
  await open();
  await type("records");
  const click = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    metaKey: true,
  });
  // Read before jsdom would follow the link.
  let prevented = true;
  document.addEventListener(
    "click",
    (event) => {
      prevented = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  await act(async () => void options()[0]!.dispatchEvent(click));
  expect(prevented).toBe(false);
  expect(navigate).not.toHaveBeenCalled();
  expect(panel()).not.toBeNull();
});

it("finds no record or article while private content is hidden, whoever provided it", async () => {
  const row = (domain: "data" | "wiki" | "content", href: string) => ({
    id: `${domain}:one`,
    label: `Quartz ${domain}`,
    domain,
    kind: "Project",
    currentFact: "",
    source: domain,
    freshness: "current" as const,
    href,
    keywords: [],
  });
  const withdraw = [
    provideSearchEntries("data", [row("data", "/data/records?record=one")]),
    provideSearchEntries("wiki", [row("wiki", "/wiki/one")]),
    provideSearchEntries("content", [row("content", "/content/writing/one")]),
  ];
  await open();
  await type("quartz");
  expect(options()).toHaveLength(4);
  // The switch works on a search that is already open.
  await act(async () => setHidePrivate(true));
  expect(options().map((option) => option.getAttribute("href"))).toEqual([
    "/content/writing/one",
  ]);
  expect(panel()!.textContent).not.toMatch(/Quartz (data|wiki)/);
  await act(async () => setHidePrivate(false));
  expect(options()).toHaveLength(4);
  for (const stop of withdraw) stop();
});

it("steps aside when a draft's guard has already handled the click", async () => {
  const navigate = vi
    .spyOn(clientRoutes, "clientNavigate")
    .mockReturnValue(true);
  const guard = (event: Event) => event.preventDefault();
  document.addEventListener("click", guard, { capture: true, once: true });
  await open();
  await type("records");
  await act(async () => options()[0]!.click());
  expect(navigate).not.toHaveBeenCalled();
  expect(panel()).toBeNull();
});

it("carries the words on to Records or Wiki, outside the address", async () => {
  await act(async () => root.render(<AdminSearch knowledgeEnabled />));
  const navigate = vi
    .spyOn(clientRoutes, "clientNavigate")
    .mockReturnValue(true);
  await open();
  await type(" quartz vein ");
  expect(labels()).toEqual([
    "Search records for “quartz vein”",
    "Search wiki text for “quartz vein”",
  ]);
  expect(options().map((option) => option.hasAttribute("href"))).toEqual([
    false,
    false,
  ]);
  // Nothing else matched, so Return carries on.
  await press("Enter");
  expect(navigate).toHaveBeenLastCalledWith("/data/records");
  expect(panel()).toBeNull();
  expect(takeSearch("records")).toBe("quartz vein");

  await open();
  await type("quartz");
  await act(async () => options()[1]!.click());
  expect(navigate).toHaveBeenLastCalledWith("/wiki/special:search");
  expect(takeSearch("wiki")).toBe("quartz");
});

it("offers no search further in while private content is hidden", async () => {
  await act(async () => root.render(<AdminSearch knowledgeEnabled />));
  await act(async () => setHidePrivate(true));
  await open();
  await type("quartz");
  expect(options()).toEqual([]);
  expect(panel()!.querySelector(".admin-search-none")!.textContent).toMatch(
    /Looking|No matches/,
  );
});

it("offers no search further in where the words would be lost on the way", async () => {
  // Content draws only its own lists, so Records loads a new document.
  stopRoutes();
  await act(async () => root.render(<AdminSearch knowledgeEnabled />));
  await open();
  await type("quartz");
  expect(options()).toEqual([]);
});

describe("on a phone or tablet", () => {
  let shell: HTMLDivElement;
  beforeEach(async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    shell = document.createElement("div");
    shell.className = "editorial-workspace-shell";
    document.body.append(shell);
  });
  afterEach(() => shell.remove());
  const tap = () =>
    act(async () => {
      opener.focus();
      document.dispatchEvent(new CustomEvent("admin:search"));
    });

  it("opens on the pages without the keyboard, over a page that takes no input", async () => {
    await tap();
    expect(document.activeElement).toBe(panel());
    expect(panel()!.hasAttribute("data-typing")).toBe(false);
    expect(shell.hasAttribute("inert")).toBe(true);
    await press("Escape");
    expect(shell.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("takes the screen once the field is used, and keeps it", async () => {
    await tap();
    await act(async () => field().focus());
    expect(panel()!.hasAttribute("data-typing")).toBe(true);
    await act(async () => field().blur());
    expect(panel()!.hasAttribute("data-typing")).toBe(true);
  });

  it("closes for a tap on the dimmed page", async () => {
    await tap();
    await act(async () => {
      document.querySelector<HTMLElement>(".admin-search-dim")!.click();
      vi.runAllTimers();
    });
    expect(panel()).toBeNull();
  });

  it("goes to the field for Cmd+K", async () => {
    await press("k", { metaKey: true });
    expect(document.activeElement).toBe(field());
  });

  it("marks the page it is on", async () => {
    await tap();
    const here = options().filter(
      (option) => option.getAttribute("aria-current") === "page",
    );
    expect(here.map((option) => option.getAttribute("href"))).toEqual(["/"]);
  });
});
