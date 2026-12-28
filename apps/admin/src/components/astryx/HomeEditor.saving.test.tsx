import { jsonResponse } from "../../lib/test-json-response";
// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_SOURCE_BYTES } from "@anipotts/content/editorial/source";
// Transform the shared SDK/Astryx graph during collection, before timed setup.
import "./HomeEditor";
let HomeEditor: typeof import("./HomeEditor").HomeEditor;
let navigation: typeof import("../../lib/editorial-navigation");
import { newWritingSource } from "../../lib/writing-draft";
import { logoutGenerationKey } from "../../lib/editorial-logout";
import type { Draft } from "../../editorial/draft-store";

type ShownToast = { body: string; endContent?: any };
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
    const dirty = React.useRef(false);
    const input = React.useRef<HTMLTextAreaElement>(null);
    React.useEffect(() => {
      latest.current = value;
      if (input.current) input.current.value = value;
    }, [resetGeneration]);
    const flush = () => {
      if (!dirty.current) return;
      dirty.current = false;
      onChange(latest.current);
    };
    flushRef.current = flush;
    // Like the real body editor, an unmounted body has nothing left to flush.
    React.useEffect(
      () => () => {
        flush();
        flushRef.current = null;
      },
      [],
    );
    return (
      <textarea
        ref={input}
        aria-label="Test article body"
        defaultValue={value}
        onChange={(event) => {
          latest.current = event.target.value;
          dirty.current = true;
          onDirty?.();
        }}
      />
    );
  },
}));
vi.mock("./RichTextField", () => ({ RichTextField: () => <p>Subtitle</p> }));
vi.mock("./RecordPanel", () => ({
  RecordPanel: ({ children }: any) => <aside>{children}</aside>,
}));
vi.mock("./SavedArticlePreview", () => ({
  SavedArticlePreview: () => <p>Preview</p>,
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const record = { kind: "writing", id: "test" } as const;
// Already public, so the review's visibility preparation leaves it unchanged.
const article = (title: string, body: string) =>
  `${newWritingSource(title)
    .replace('summary: ""', 'summary: "Synthetic summary"')
    .replace(
      "status: draft",
      "status: published\npublished_at: 2026-09-20",
    )}${body}`;
const source = article("Original title", "Original body.");
const mine = article("Original title", "Retained private body.");
const draft: Draft = {
  key: "content/public/writing/test.md",
  source,
  revision: 1,
  updatedAt: 1,
  discardedAt: null,
  basePublicationId: null,
  baseSourceSha256: "a".repeat(64),
};
const saved: Draft = {
  ...draft,
  source: article("Saved title", "Saved on another device."),
  revision: 3,
};
type SaveInput = {
  source: string;
  expectedRevision: number;
  requestId: string;
};
let root: Root;
let host: HTMLDivElement;
let compared: Draft | null;
let fetcher: ReturnType<
  typeof vi.fn<(url: string, options?: RequestInit) => Promise<Response>>
>;
/** Overrides the save reply; undefined falls through to the default server. */
let answerSave: (input: SaveInput, body: string) => Response | undefined;
function response(data: unknown, status = 200) {
  return jsonResponse(JSON.stringify(data), { status });
}
function buttons(label: string) {
  return [...host.querySelectorAll("button")].filter(
    (element) => element.textContent?.trim() === label,
  );
}
function button(label: string) {
  const found = buttons(label)[0];
  expect(found, label).toBeTruthy();
  return found!;
}
function body() {
  return host.querySelector(
    '[aria-label="Test article body"]',
  ) as HTMLTextAreaElement | null;
}
async function type(value: string) {
  await act(async () => {
    const input = body()!;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** Let the typing pause elapse so the save scheduler flushes. */
async function pause() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
}
function saveBodies(): SaveInput[] {
  return saves().map(([, init]) => JSON.parse(String(init?.body)));
}
async function click(label: string) {
  await act(async () => {
    button(label).click();
  });
}
function saves() {
  return fetcher.mock.calls.filter(([url]) => String(url).includes("/save?"));
}
/** Opens the saved draft without editing it. */
async function mountClean() {
  await act(async () => {
    root.render(<HomeEditor record={record} />);
  });
  await act(async () => {
    await vi.waitFor(() => expect(body()).not.toBeNull(), { timeout: 2000 });
  });
}
/** Let the page render between looks: inside one act it would stay as it was. */
const eventually = (check: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
      check();
    },
    { timeout: 4000 },
  );
const edited = "This was also edited somewhere else";
/** Edits the draft. The first save's answer cannot be confirmed. */
async function mount(ready = edited) {
  await mountClean();
  await type("\nRetained private body.");
  await eventually(() => expect(host.textContent).toContain(ready));
}
const conflict = (current: Draft | null) => () =>
  saves().length === 1
    ? response(
        {
          ok: false,
          code: "revision_conflict",
          current,
          conflictId: saveBodies()[0]!.requestId,
          valid: true,
        },
        409,
      )
    : undefined;
beforeEach(async () => {
  vi.resetModules();
  ({ HomeEditor } = await import("./HomeEditor"));
  navigation = await import("../../lib/editorial-navigation");
  vi.stubGlobal("React", React);
  // jsdom has no Web Locks, which sign-out needs.
  if (!navigator.locks)
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: async (_name: string, ...rest: unknown[]) => {
          const task = rest[rest.length - 1] as () => unknown;
          return await task();
        },
      },
    });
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
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal(
    "fetch",
    (fetcher = vi.fn(async (url: string, options?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/save?")) {
        const input = JSON.parse(String(options?.body));
        const answer = answerSave(input, String(options?.body));
        if (answer) return answer;
        if (saves().length === 1)
          return response(
            { ok: false, code: "save_reconciliation_required" },
            409,
          );
        return response({
          ok: true,
          draft: {
            ...saved,
            source: input.source,
            revision: input.expectedRevision + 1,
          },
        });
      }
      if (url.includes("/draft?")) return response({ draft: compared });
      if (url.includes("/restore?"))
        return response({
          draft: {
            ...compared,
            discardedAt: null,
            revision: compared!.revision + 1,
          },
        });
      return response({
        base: {
          source,
          publicationId: null,
          sourceSha256: draft.baseSourceSha256,
          inventoryVersion: 0,
        },
        draft,
        history: [draft],
        publication: null,
        publishing: "not_configured",
      });
    })),
  );
  toasts.length = 0;
  compared = saved;
  answerSave = () => undefined;
  window.history.replaceState(null, "", "/content/writing/test");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("asks which text to keep, in the page and not as code", async () => {
  await mount();
  expect(saves()).toHaveLength(1);
  // Both texts are shown as words, never as Markdown source or a diff.
  expect(host.textContent).toContain("Saved on another device.");
  expect(host.textContent).toContain("Retained private body.");
  expect(host.textContent).not.toContain("status: published");
  await click("Keep mine");
  await eventually(() => expect(saves()).toHaveLength(2));
  const [first, next] = saveBodies();
  expect(next).toMatchObject({ source: mine, expectedRevision: 3 });
  expect(next!.requestId).not.toBe(first!.requestId);
  expect(host.textContent).not.toContain(edited);
});

it.each([
  ["an unconfirmed save", () => undefined],
  ["a conflict", () => conflict(saved)()],
])("uses the other text without writing, after %s", async (_, reply) => {
  answerSave = reply;
  await mount();
  await click("Use the other one");
  expect(saves()).toHaveLength(1);
  expect(body()!.value).toContain("Saved on another device.");
  expect(host.textContent).not.toContain(edited);
  // Changing one's mind brings the first text back.
  await act(async () => toasts.at(-1)!.endContent.props.onClick());
  expect(body()!.value).toContain("Retained private body.");
});

it("does not undo over what was written since", async () => {
  await mount();
  await click("Use the other one");
  const undo = toasts.at(-1)!.endContent.props.onClick;
  await type("Written after choosing.");
  await act(async () => undo());
  expect(body()!.value).toBe("Written after choosing.");
  expect(toasts.at(-1)!.body).toContain("You’ve written since then.");
});

it("keeps what was typed while the question was on screen", async () => {
  await mount();
  await type("Typed after the question.");
  await click("Keep mine");
  await eventually(() => expect(saves()).toHaveLength(2));
  expect(saveBodies()[1]!.source).toContain("Typed after the question.");
});

it("says nothing when the lost save had arrived after all", async () => {
  compared = { ...saved, source: mine };
  await mountClean();
  await type("\nRetained private body.");
  await eventually(() =>
    expect(
      host.querySelector("[data-save-state]")?.getAttribute("data-save-state"),
    ).toBe("draft"),
  );
  expect(saves()).toHaveLength(1);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it.each([
  ["the saved draft is gone", () => undefined],
  ["a conflict reports no saved draft", () => conflict(null)()],
])("starts the draft again by itself when %s", async (_, reply) => {
  compared = null;
  answerSave = reply;
  await mountClean();
  await type("\nRetained private body.");
  await eventually(() => expect(saves()).toHaveLength(2));
  expect(saveBodies()[1]).toMatchObject({ source: mine, expectedRevision: 0 });
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("keeps the text when the last save cannot be checked, then looks again", async () => {
  let reachable = false;
  const serve = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url: string, options?: RequestInit) =>
    url.includes("/draft?") && !reachable
      ? response({ error: "unavailable" }, 503)
      : serve(url, options),
  );
  await mount("Couldn’t check your last save.");
  expect(body()!.value).toContain("Retained private body.");
  reachable = true;
  await click("Try again");
  await eventually(() => expect(host.textContent).toContain(edited));
  expect(saves()).toHaveLength(1);
});

it("ignores a comparison that answers after signing out", async () => {
  const pending: { finish?: (value: Response) => void } = {};
  const serve = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url: string, options?: RequestInit) =>
    url.includes("/draft?")
      ? new Promise<Response>((resolve) => (pending.finish = resolve))
      : serve(url, options),
  );
  await mountClean();
  await type("\nRetained private body.");
  await eventually(() => expect(pending.finish).toBeTypeOf("function"));
  await act(async () => {
    window.dispatchEvent(new Event(logoutGenerationKey));
    pending.finish!(response({ draft: saved }));
  });
  expect(host.textContent).not.toContain(edited);
  expect(saves()).toHaveLength(1);
});

it("restores a draft deleted elsewhere together with the edits here", async () => {
  compared = { ...saved, discardedAt: 1 };
  await mount("This was deleted somewhere else");
  await click("Restore with my edits");
  await eventually(() => expect(saves()).toHaveLength(2));
  const restore = fetcher.mock.calls.find(([url]) => url.includes("/restore?"));
  expect(JSON.parse(String(restore![1]?.body))).toEqual({
    expectedRevision: 3,
  });
  expect(saveBodies()[1]).toMatchObject({ source: mine, expectedRevision: 4 });
});

it("stops resending text the server refused, then saves a different edit", async () => {
  answerSave = (input) =>
    input.source.endsWith("Refused body.")
      ? response({ ok: false, code: "invalid_draft_request", valid: true }, 400)
      : undefined;
  await mountClean();
  await type("Refused body.");
  await pause();
  await type("Refused body. Almost");
  await type("Refused body.");
  await pause();
  expect(saves()).toHaveLength(1);
  expect(host.textContent).toContain("The server didn’t accept this.");
  expect(button("Download a copy").disabled).toBe(false);
  // The first save the fake server accepts asks for a check by default.
  answerSave = (input) =>
    response({ ok: true, draft: { ...draft, source: input.source } });
  await type("Accepted body.");
  await pause();
  expect(saves()).toHaveLength(2);
  const [refused, next] = saveBodies();
  expect(next!.source).toContain("Accepted body.");
  expect(next!.expectedRevision).toBe(1);
  expect(next!.requestId).not.toBe(refused!.requestId);
  expect(host.textContent).not.toContain("The server didn’t accept this.");
});

it("saves at once on the save shortcut, and keeps the browser out of it", async () => {
  await mountClean();
  await type("Synthetic shortcut text");
  const key = new KeyboardEvent("keydown", {
    key: "s",
    metaKey: true,
    cancelable: true,
  });
  await act(async () => window.dispatchEvent(key));
  expect(key.defaultPrevented).toBe(true);
  expect(saves()).toHaveLength(1);
});

it("never sends text over the save limit, and offers a copy", async () => {
  await mountClean();
  await type("x".repeat(MAX_SOURCE_BYTES * 6 + 2048));
  await pause();
  await act(async () => navigation.navigateAdmin("/content"));
  expect(saves()).toHaveLength(0);
  expect(host.textContent).toContain("This is too long to save.");
  class DownloadURL extends URL {
    static createObjectURL = vi.fn(() => "blob:synthetic-oversized");
    static revokeObjectURL = vi.fn();
  }
  vi.stubGlobal("URL", DownloadURL);
  const download = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  await click("Download a copy");
  expect(download).toHaveBeenCalledOnce();
  expect(saves()).toHaveLength(0);
});

it.each([
  ["refused text", "The server didn’t accept this."],
  ["two versions", edited],
])(
  "stays on the page with %s, with one message about it",
  async (kind, message) => {
    const commit = vi
      .spyOn(navigation, "commitAdminNavigation")
      .mockImplementation(() => {});
    if (kind === "refused text")
      answerSave = () =>
        response(
          { ok: false, code: "invalid_draft_request", valid: true },
          400,
        );
    await mount(message);
    toasts.length = 0;
    const main = document.createElement("div");
    main.id = "astryx-app-shell-main";
    main.scrollTo = vi.fn();
    document.body.append(main);
    await act(async () => navigation.navigateAdmin("/content"));
    expect(commit).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    // The banner is at the top, so the page goes there.
    expect(main.scrollTo).toHaveBeenCalledWith(0, 0);
    main.remove();
  },
);

it("says a save got no answer, and sends it again when asked", async () => {
  answerSave = () =>
    saves().length === 1 ? response({ error: "unavailable" }, 503) : undefined;
  await mountClean();
  await type("Offline body.");
  await eventually(() =>
    expect(toasts.at(-1)?.body).toContain("Not saved yet."),
  );
  await act(async () => toasts.at(-1)!.endContent.props.clickAction());
  await eventually(() => expect(saves()).toHaveLength(2));
  // The same request, so the server cannot store it twice.
  expect(saveBodies()[1]!.requestId).toBe(saveBodies()[0]!.requestId);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("locks on expired save without replay and offers the owner's latest edits for download", async () => {
  answerSave = () => response({ error: "unauthorized" }, 401);
  await mountClean();
  await type("Latest synthetic private edits.");
  await pause();
  expect(host.textContent).toContain("Session ended");
  expect(body()).toBeNull();
  expect(saves()).toHaveLength(1);
  const reentry = [...host.querySelectorAll("a")].find((link) =>
    link.textContent?.includes("Sign in again"),
  );
  expect(reentry?.getAttribute("href")).toBe("/content/writing/test");
  await pause();
  expect(saves()).toHaveLength(1);
});
it("clears visible private text on pagehide and stays locked after BFCache resume", async () => {
  await mountClean();
  await act(async () => window.dispatchEvent(new Event("pagehide")));
  expect(body()).toBeNull();
  expect(host.textContent).not.toContain("Original body.");
  await act(async () =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  expect(host.textContent).toContain("Session ended");
});

it("retains dirty body and actual title buffers on expiry before the typing pause", async () => {
  await mountClean();
  await type("Newest unflushed body.");
  const title = host.querySelector(
    ".document-title textarea",
  ) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(title, "Newest buffered title");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const { lockProtectedSession } =
    await import("../../lib/protected-admin-json");
  await act(async () => lockProtectedSession("expired"));
  expect(body()).toBeNull();
  await pause();
  expect(saves()).toHaveLength(0);
});
it("dirty body and title unmount callbacks cannot throw or repopulate on explicit logout", async () => {
  await mountClean();
  await type("Never repopulate this body.");
  const title = host.querySelector(
    ".document-title textarea",
  ) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(title, "Never repopulate title");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const { clearEditorialBrowserState } =
    await import("../../lib/editorial-logout");
  await act(async () => {
    expect(await clearEditorialBrowserState(localStorage)).toBe(true);
  });
  expect(body()).toBeNull();
  expect(host.textContent).not.toContain("Never repopulate");
  await pause();
  expect(saves()).toHaveLength(0);
});
