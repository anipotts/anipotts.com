// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publicationSourceHash } from "@anipotts/content/editorial/publication-contract";
import type { DirectPublicationStatus } from "../../lib/editorial-publication-status";
import { jsonResponse } from "../../lib/test-json-response";
import { newWritingSource } from "../../lib/writing-draft";
import { takeDeleted } from "../../lib/deleted-record";
import * as navigation from "../../lib/editorial-navigation";
import { RECORD_SAVED_EVENT } from "../../lib/editorial-inventory-events";
import { HomeEditor } from "./HomeEditor";

type ShownToast = { body: string; type?: string; endContent?: any };
const toasts = vi.hoisted(() => [] as ShownToast[]);
vi.mock("@astryxdesign/core/Toast", () => ({
  useToast: () => (toast: ShownToast) => {
    toasts.push(toast);
    return () => {};
  },
}));
vi.mock("./ArticleBody", () => ({
  ArticleBody: ({
    value,
    onChange,
    flushRef,
    onDirty,
    resetGeneration,
  }: any) => {
    const latest = React.useRef(value);
    const typed = React.useRef(false);
    flushRef.current = () => {
      if (typed.current) onChange(latest.current);
      typed.current = false;
    };
    return (
      <textarea
        key={resetGeneration}
        aria-label="Test article body"
        defaultValue={value}
        onChange={(event) => {
          latest.current = event.target.value;
          typed.current = true;
          onDirty?.();
        }}
      />
    );
  },
}));
vi.mock("./RichTextField", () => ({ RichTextField: () => <p>Subtitle</p> }));
vi.mock("./SavedArticlePreview", () => ({
  SavedArticlePreview: () => <p>Article preview</p>,
}));
vi.mock("./RecordPanel", () => ({
  RecordPanel: ({ title, children, onClose }: any) => (
    <aside aria-label={title}>
      <button onClick={onClose}>Close panel</button>
      {children}
    </aside>
  ),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const record = { kind: "writing", id: "test" } as const;
const article = (title: string, status = "draft", body = "The body.") =>
  newWritingSource(title)
    .replace('summary: ""', 'summary: "A short summary"')
    .replace(
      "status: draft",
      status === "draft"
        ? "status: draft"
        : `status: ${status}\npublished_at: 2026-09-20`,
    ) + body;

type Post = { action: string; body: Record<string, any> };
let root: Root;
let host: HTMLDivElement;
/** A small website: what is live, what is saved, and its last publication. */
let site: {
  base: { source: string; publicationId: string | null };
  draft: { source: string; revision: number; discardedAt: number | null };
  job: Partial<DirectPublicationStatus> | null;
};
let posts: Post[];
/** Answers instead of the website when it returns something. */
let answer: (post: Post) => Response | undefined | Promise<Response>;

const reply = (data: unknown, status = 200) =>
  jsonResponse(JSON.stringify(data), { status });
const sent = (action: string) => posts.filter((post) => post.action === action);

function job(
  change: Partial<DirectPublicationStatus>,
): Partial<DirectPublicationStatus> {
  return {
    mode: "direct",
    action: "publish",
    id: "earlier",
    phase: "live",
    revision: 1,
    version: 1,
    attempts: 1,
    dueAt: Date.now(),
    blocked: null,
    superseded: false,
    publicationId: null,
    verifiedAt: null,
    canCancel: false,
    ...change,
  } as Partial<DirectPublicationStatus>;
}

async function serve(url: string, init?: RequestInit): Promise<Response> {
  const action = new URL(url, "http://localhost").pathname.split("/").pop()!;
  if (action === "csrf") return reply({ csrf: "test-only" });
  const stored = {
    ...site.draft,
    key: "content/public/writing/test.md",
    updatedAt: 1,
    basePublicationId: site.base.publicationId,
    baseSourceSha256: "a".repeat(64),
  };
  const base = {
    ...site.base,
    sourceSha256: await publicationSourceHash(site.base.source),
    inventoryVersion: 0,
  };
  if (init?.method !== "POST") {
    if (action === "baseline") return reply({ base });
    if (action === "publication") return reply({ publication: site.job });
    if (action === "draft") return reply({ draft: stored });
    return reply({
      base,
      draft: stored,
      history: [stored],
      publication: site.job,
      publishing: "ready",
    });
  }
  const post = { action, body: JSON.parse(String(init.body)) };
  posts.push(post);
  const special = await answer(post);
  if (special) return special;
  if (action === "save") {
    site.draft = {
      source: post.body.source,
      revision: post.body.expectedRevision + 1,
      discardedAt: null,
    };
    return reply({ ok: true, draft: { ...stored, ...site.draft } });
  }
  if (action === "publish" || action === "unpublish") {
    const source =
      action === "publish"
        ? site.draft.source
        : site.base.source.replace("status: published", "status: draft");
    const publicationId = `version-${posts.length}`;
    site.base = { source, publicationId };
    site.job = job({
      action,
      id: post.body.operationId,
      revision: post.body.expectedRevision,
      publicationId,
      verifiedAt: 1000,
      sourceSha256: await publicationSourceHash(source),
    });
    return reply({ publication: site.job });
  }
  if (action === "cancel-publication") {
    site.job = { ...site.job, phase: "cancelled", version: 2 };
    return reply({ publication: site.job });
  }
  if (action === "discard" || action === "restore") {
    site.draft = {
      ...site.draft,
      revision: post.body.expectedRevision + 1,
      discardedAt: action === "discard" ? 1 : null,
    };
    return reply({ ok: true, draft: { ...stored, ...site.draft } });
  }
  throw new Error(`unexpected ${action}`);
}

async function mount({ search = "", localPreview = false } = {}) {
  window.history.replaceState(null, "", `/content/writing/test${search}`);
  await act(async () => {
    root.render(
      <HomeEditor
        record={record}
        localPreview={localPreview}
        back={{ href: "/content/writing", label: "Back to Writing" }}
        publicUrl={(path) => `https://example.test${path}`}
      />,
    );
  });
  await eventually(() => expect(field()).not.toBeNull());
}
/** Let the page render between looks: inside one act it would stay as it was. */
const eventually = (check: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
      check();
    },
    { timeout: 5000 },
  );
const field = () =>
  host.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Test article body"]',
  );
const title = () =>
  host.querySelector<HTMLTextAreaElement>(".document-title textarea")!;
async function type(input: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const named = (label: string, within: ParentNode = host) =>
  [...within.querySelectorAll<HTMLElement>("button, a")].find(
    (element) =>
      element.textContent?.trim() === label ||
      element.getAttribute("aria-label") === label,
  );
async function click(label: string, within: ParentNode = host) {
  const found = named(label, within);
  expect(found, label).toBeTruthy();
  await act(async () => found!.click());
}
const sheet = () =>
  host.querySelector<HTMLElement>(
    'aside[aria-label="Publish"], aside[aria-label="Update"], aside[aria-label="Published"]',
  );
const bar = () => host.querySelector<HTMLElement>(".editor-bar")!;
/** The button in the bar, then the one in the sheet it opens. */
async function publish(label = "Publish") {
  await click(label, bar());
  await click(label, sheet()!);
}
async function openMenu() {
  await click("More actions");
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}
async function choose(label: string) {
  const item = (await openMenu()).find(
    (node) => node.textContent?.trim() === label,
  );
  expect(item, label).toBeTruthy();
  await act(async () => item!.click());
}
const dialog = () =>
  document.querySelector<HTMLElement>('[role="alertdialog"], dialog[open]')!;
const lastToast = () => toasts.at(-1);
const status = () => host.querySelector(".editor-save-status")?.textContent;

beforeEach(() => {
  toasts.length = 0;
  posts = [];
  answer = () => undefined;
  site = {
    base: { source: article("Original title"), publicationId: null },
    draft: {
      source: article("Original title"),
      revision: 1,
      discardedAt: null,
    },
    job: null,
  };
  vi.stubGlobal("React", React);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      matches: false,
      media,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  for (const [name, open] of [
    ["showModal", true],
    ["show", true],
    ["close", false],
  ] as const)
    Object.defineProperty(HTMLDialogElement.prototype, name, {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = open;
      },
    });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("fetch", vi.fn(serve));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("asks for a copy again by the same id when its answer was lost", async () => {
  // The first address is taken, and the second one's answer never arrives.
  answer = (post) =>
    post.action === "create"
      ? reply({}, sent("create").length % 2 ? 409 : 502)
      : undefined;
  await mount();
  await choose("Duplicate");
  await eventually(() => expect(sent("create")).toHaveLength(2));
  await eventually(() =>
    expect(lastToast()?.body).toBe("Couldn’t duplicate it. Try again."),
  );
  await choose("Duplicate");
  await eventually(() => expect(sent("create")).toHaveLength(4));
  const ids = sent("create").map((post) => post.body.requestId);
  expect(ids[0]).not.toBe(ids[1]);
  expect(ids.slice(2)).toEqual(ids.slice(0, 2));
});

/** The record is on the website and nothing is waiting. */
function alreadyLive(draftTitle = "Original title") {
  site.base = {
    source: article("Original title", "published"),
    publicationId: "version-0",
  };
  site.draft.source = article(draftTitle, "published");
}

it("publishes in two taps and says so", async () => {
  await mount();
  expect(status()).toBe("Draft");
  await click("Publish", bar());
  // Opening the sheet asks nothing of the server and changes nothing.
  expect(posts).toEqual([]);
  expect(sheet()!.textContent).toContain(
    "It goes on the website for everyone.",
  );
  expect(sheet()!.textContent).toContain("anipotts.com/writing/test");
  await click("Publish", sheet()!);
  await eventually(() => expect(lastToast()?.body).toBe("Published"));
  expect(sent("publish")).toHaveLength(1);
  expect(sent("publish")[0]!.body).toEqual({
    expectedRevision: 2,
    operationId: expect.any(String),
    discloseSource: true,
    reviewedSourceSha256: await publicationSourceHash(site.draft.source),
    expectedBaselineSha256: await publicationSourceHash(
      article("Original title"),
    ),
    expectedPublicationId: null,
  });
  expect(site.base.source).toContain("status: published");
  expect(site.base.source).toContain("published_at:");
  expect(lastToast()!.endContent.props.href).toBe(
    "https://example.test/writing/test",
  );
  expect(sheet()).toBeNull();
  await eventually(() => expect(status()).toBe("Live"));
});

it("sends one request however often the button is tapped", async () => {
  let finish!: (response: Response) => void;
  answer = ({ action }) =>
    action === "publish"
      ? new Promise<Response>((resolve) => (finish = resolve))
      : undefined;
  alreadyLive("New title");
  await mount();
  await click("Update", bar());
  const button = named("Update", sheet()!)!;
  await act(async () => {
    button.click();
    button.click();
  });
  await eventually(() => expect(sent("publish")).toHaveLength(1));
  expect(sheet()!.textContent).toContain("Publishing takes a few seconds.");
  await act(async () => finish(reply({ error: "reader_not_ready" }, 409)));
  expect(sent("publish")).toHaveLength(1);
  expect(sheet()!.textContent).not.toContain("Publishing takes a few seconds.");
});

it("publishes the text that is still being typed", async () => {
  alreadyLive();
  await mount();
  await click("Update", bar());
  await type(title(), "Typed after opening the sheet");
  await click("Update", sheet()!);
  await eventually(() =>
    expect(lastToast()?.body).toBe("The website is up to date"),
  );
  expect(site.base.source).toContain("Typed after opening the sheet");
});

it("sends the author to an empty title instead of publishing it", async () => {
  site.draft.source = article("Original title").replace(
    'title: "Original title"',
    'title: ""',
  );
  await mount();
  await click("Publish", bar());
  expect(sheet()!.textContent).toContain("Finish these first:");
  expect(named("Publish", sheet()!)!.hasAttribute("disabled")).toBe(true);
  await click("Add title", sheet()!);
  expect(sheet()).toBeNull();
  await eventually(() => expect(document.activeElement).toBe(title()));
  expect(posts).toEqual([]);
});

it("says the website already has this version", async () => {
  alreadyLive();
  await mount({ search: "?view=review" });
  await eventually(() =>
    expect(host.querySelector('aside[aria-label="Published"]')).not.toBeNull(),
  );
  expect(sheet()!.textContent).toContain(
    "The website has your latest version.",
  );
  expect(named("View on site", sheet()!)!.getAttribute("href")).toBe(
    "https://example.test/writing/test",
  );
});

it("shows what changed only when asked", async () => {
  alreadyLive("New title");
  await mount();
  await click("Update", bar());
  expect(sheet()!.textContent).not.toContain("New title".repeat(2));
  const before = sheet()!.textContent;
  await click("See what changed", sheet()!);
  expect(sheet()!.textContent!.length).toBeGreaterThan(before!.length);
  expect(sheet()!.textContent).toContain("Original");
});

it("asks once before replacing a page that changed somewhere else", async () => {
  alreadyLive("Mine");
  await mount();
  site.base = {
    source: article("Theirs", "published"),
    publicationId: "version-elsewhere",
  };
  await publish("Update");
  await eventually(() =>
    expect(sheet()!.textContent).toContain("The live page changed"),
  );
  expect(sent("publish")).toEqual([]);
  await click("Replace it", sheet()!);
  await eventually(() => expect(sheet()).toBeNull());
  expect(site.base.source).toContain("Mine");
});

it("says what is wrong and lets the author try again", async () => {
  answer = ({ action }) =>
    action === "publish" && sent("publish").length === 1
      ? reply(
          {
            error: "invalid_snapshot",
            issues: [{ code: "duplicate_slug", field: "slug", record }],
          },
          409,
        )
      : undefined;
  await mount();
  await publish();
  await eventually(() =>
    expect(sheet()!.textContent).toContain(
      "Something else already uses this address.",
    ),
  );
  // Editing answers the problem, so the button works again.
  await type(title(), "Fixed title");
  await act(async () => void (await new Promise((r) => setTimeout(r, 700))));
  await click("Publish", sheet()!);
  await eventually(() => expect(lastToast()?.body).toBe("Published"));
});

it("finds out what happened when the answer is lost", async () => {
  answer = async ({ action, body }) => {
    if (action !== "publish") return undefined as never;
    site.base = { source: site.draft.source, publicationId: "arrived" };
    site.job = job({
      id: body.operationId,
      revision: body.expectedRevision,
      publicationId: "arrived",
      verifiedAt: 1000,
      sourceSha256: await publicationSourceHash(site.draft.source),
    });
    throw new TypeError("network lost");
  };
  await mount();
  await publish();
  await eventually(() => expect(lastToast()?.body).toBe("Published"));
  expect(sent("publish")).toHaveLength(1);
});

it("steps past a publication that got stuck", async () => {
  site.job = job({
    phase: "validate",
    canCancel: true,
    blocked: "publication_base_changed",
  });
  await mount();
  await click("Publish", bar());
  await click("Try again", sheet()!);
  await eventually(() => expect(lastToast()?.body).toBe("Published"));
  expect(sent("cancel-publication")).toHaveLength(1);
  expect(sent("publish")).toHaveLength(1);
});

it("keeps publishing off in a local preview", async () => {
  alreadyLive("New title");
  await mount({ search: "?view=review", localPreview: true });
  expect(sheet()!.textContent).toContain("Publishing is turned off here.");
  expect(named("Update", sheet()!)!.hasAttribute("disabled")).toBe(true);
  const labels = (await openMenu()).map((item) => item.textContent?.trim());
  expect(labels).toContain("Open production editor");
  expect(labels).not.toContain("Unpublish");
  expect(labels).not.toContain("Delete");
});

it("takes a page off the website after one warning", async () => {
  alreadyLive();
  await mount();
  await choose("Unpublish");
  expect(dialog().textContent).toContain("Take this off the website?");
  expect(posts).toEqual([]);
  await click("Unpublish", dialog());
  await eventually(() => expect(lastToast()?.body).toBe("Off the website"));
  expect(sent("unpublish")).toHaveLength(1);
  expect(site.base.source).toContain("status: draft");
  // The text stays, and the button offers to publish again.
  expect(field()!.value).toContain("The body.");
  await eventually(() => expect(named("Publish", bar())).toBeTruthy());
});

it("discards edits back to the live version, with a way back", async () => {
  alreadyLive("Edited title");
  await mount();
  await choose("Discard edits");
  await click("Discard", dialog());
  expect(title().value).toBe("Original title");
  expect(lastToast()?.body).toBe("Edits discarded");
  await act(async () => lastToast()!.endContent.props.onClick());
  expect(title().value).toBe("Edited title");
  expect(lastToast()?.body).toBe("Your text is back");
});

it("clears everything under the title, with a way back", async () => {
  await mount();
  await choose("Clear");
  expect(dialog().textContent).toContain("Clear everything under the title?");
  await click("Clear", dialog());
  await eventually(() => expect(site.draft.source).not.toContain("The body."));
  expect(title().value).toBe("Original title");
  await act(async () => lastToast()!.endContent.props.onClick());
  await eventually(() => expect(site.draft.source).toContain("The body."));
});

it("deletes a live page by taking it down first", async () => {
  const leave = vi
    .spyOn(navigation, "commitAdminNavigation")
    .mockImplementation(() => {});
  const told: CustomEvent[] = [];
  const listen = (event: Event) => told.push(event as CustomEvent);
  window.addEventListener(RECORD_SAVED_EVENT, listen);
  alreadyLive();
  await mount();
  await choose("Delete");
  expect(dialog().textContent).toContain("It comes off the website now.");
  await click("Delete", dialog());
  await eventually(() =>
    expect(leave).toHaveBeenCalledWith("/content/writing"),
  );
  window.removeEventListener(RECORD_SAVED_EVENT, listen);
  // An older event may still follow it; every tab keeps the newer revision.
  expect(told.map((event) => event.detail)).toContainEqual(
    expect.objectContaining({
      record,
      revision: site.draft.revision,
      deleted: true,
      changesPending: false,
    }),
  );
  expect(posts.map((post) => post.action)).toEqual(["unpublish", "discard"]);
  expect(takeDeleted()).toEqual({ record, revision: site.draft.revision });
});

it("deletes nothing when the page cannot be taken down", async () => {
  const leave = vi
    .spyOn(navigation, "commitAdminNavigation")
    .mockImplementation(() => {});
  answer = ({ action }) =>
    action === "unpublish"
      ? reply({ error: "reader_not_ready" }, 409)
      : undefined;
  alreadyLive();
  await mount();
  await choose("Delete");
  await click("Delete", dialog());
  await eventually(() =>
    expect(lastToast()?.body).toContain("Nothing was deleted."),
  );
  expect(sent("discard")).toEqual([]);
  expect(leave).not.toHaveBeenCalled();
});

it("waits for a page on its way to the website, then takes it down", async () => {
  const leave = vi
    .spyOn(navigation, "commitAdminNavigation")
    .mockImplementation(() => {});
  site.job = job({ phase: "commit" });
  await mount();
  await choose("Delete");
  await click("Delete", dialog());
  expect(sent("discard")).toEqual([]);
  site.base = {
    source: article("Original title", "published"),
    publicationId: "arrived",
  };
  site.job = job({ publicationId: "arrived", verifiedAt: 1000 });
  await eventually(() => expect(leave).toHaveBeenCalled());
  expect(posts.map((post) => post.action)).toEqual(["unpublish", "discard"]);
});

it("deletes nothing while the latest text isn’t saved", async () => {
  const leave = vi
    .spyOn(navigation, "commitAdminNavigation")
    .mockImplementation(() => {});
  answer = ({ action }) =>
    action === "save" ? reply({ error: "unavailable" }, 503) : undefined;
  await mount();
  await type(field()!, "Only on this screen.");
  await choose("Delete");
  await click("Delete", dialog());
  await eventually(() =>
    expect(toasts.map((toast) => toast.body)).toContain(
      "Nothing was deleted. Your latest edits aren’t saved yet.",
    ),
  );
  expect(sent("discard")).toEqual([]);
  expect(leave).not.toHaveBeenCalled();
  expect(field()!.value).toBe("Only on this screen.");
});

it("restores a deleted page where it stands and tells the library", async () => {
  site.draft.discardedAt = 1;
  const saved: CustomEvent[] = [];
  const listen = (event: Event) => saved.push(event as CustomEvent);
  window.addEventListener(RECORD_SAVED_EVENT, listen);
  try {
    await mount();
    expect(host.textContent).toContain("This article is deleted");
    expect(named("Publish", bar())!.hasAttribute("disabled")).toBe(true);
    await click("Restore");
    await eventually(() => expect(lastToast()?.body).toBe("Restored"));
    expect(host.textContent).not.toContain("This article is deleted");
    expect(saved.at(-1)!.detail).toMatchObject({ record, revision: 2 });
  } finally {
    window.removeEventListener(RECORD_SAVED_EVENT, listen);
  }
});

it("tells the library a page is live only once that is verified", async () => {
  const events: CustomEvent[] = [];
  const listen = (event: Event) => events.push(event as CustomEvent);
  window.addEventListener(RECORD_SAVED_EVENT, listen);
  try {
    alreadyLive();
    site.job = job({
      publicationId: "version-0",
      verifiedAt: null,
      sourceSha256: await publicationSourceHash(site.base.source),
    });
    await mount();
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(events).toEqual([]);
    act(() => root.unmount());
    root = createRoot(host);
    site.job = { ...site.job, verifiedAt: 1000 };
    await mount();
    await eventually(() => expect(events).toHaveLength(1));
    expect(events[0]!.detail).toMatchObject({
      record,
      changesPending: false,
      publishedAt: new Date(1000).toISOString(),
    });
  } finally {
    window.removeEventListener(RECORD_SAVED_EVENT, listen);
  }
});

it("does not call later typing saved when an earlier save lands", async () => {
  let finish!: (response: Response) => void;
  answer = ({ action }) =>
    action === "save" && !finish
      ? new Promise<Response>((resolve) => (finish = resolve))
      : undefined;
  await mount();
  await type(title(), "First title");
  await eventually(() => expect(sent("save")).toHaveLength(1));
  await type(title(), "Newer title");
  const first = sent("save")[0]!.body.source;
  await act(async () =>
    finish(
      reply({
        ok: true,
        draft: { ...site.draft, source: first, revision: 2, updatedAt: 1 },
      }),
    ),
  );
  expect(title().value).toBe("Newer title");
  expect(
    host.querySelector("[data-save-state]")?.getAttribute("data-save-state"),
  ).not.toBe("saved");
});

it("releases an unread error body and offers to load again", async () => {
  const cancel = vi.fn(async () => undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const failed = new Response("unavailable", { status: 503 });
      Object.defineProperty(failed, "body", { value: { cancel } });
      return failed;
    }),
  );
  await act(async () => root.render(<HomeEditor record={record} />));
  await eventually(() =>
    expect(host.textContent).toContain("Couldn’t load this draft."),
  );
  expect(cancel).toHaveBeenCalledOnce();
});
