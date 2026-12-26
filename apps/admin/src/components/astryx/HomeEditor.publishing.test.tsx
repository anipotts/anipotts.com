import { jsonResponse } from "../../lib/test-json-response";
// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { SaveScheduler } from "../../lib/save-scheduler";
import { newWritingSource } from "../../lib/writing-draft";
import { HomeEditor } from "./HomeEditor";
import { RECORD_SAVED_EVENT } from "../../lib/editorial-inventory-events";

vi.mock("@astryxdesign/core/Toast", () => ({ useToast: () => () => {} }));
vi.mock("./ArticleBody", () => ({
  ArticleBody: ({ value, onChange, flushRef, onDirty }: any) => {
    const latest = React.useRef(value);
    flushRef.current = () => onChange(latest.current);
    return (
      <textarea
        aria-label="Test article body"
        defaultValue={value}
        onChange={(e) => {
          latest.current = e.target.value;
          onDirty?.();
        }}
      />
    );
  },
}));
vi.mock("./RichTextField", () => ({ RichTextField: () => <p>Subtitle</p> }));
vi.mock("./SavedArticlePreview", () => ({
  SavedArticlePreview: ({ src }: any) => (
    <>
      <iframe
        title="Saved article preview"
        src={src}
        data-preview-revision={new URL(
          src,
          window.location.origin,
        ).searchParams.get("revision")}
      />
      <p>Article preview</p>
    </>
  ),
}));
vi.mock("./RecordPanel", () => ({
  RecordPanel: ({ title, children, onClose }: any) => (
    <aside aria-label={title}>
      <button onClick={onClose}>Close panel</button>
      {children}
    </aside>
  ),
}));
vi.mock("./ReviewChanges", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ReviewChanges")>()),
  ReviewChanges: ({ after, labelledBy }: any) => (
    <pre
      aria-label="Reviewed source"
      aria-labelledby={labelledBy}
      className="editor-revision-diff"
    >
      {after}
    </pre>
  ),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLDivElement;
// Already public, so the review's visibility preparation leaves it unchanged.
const source =
  newWritingSource("Original title")
    .replace('summary: ""', 'summary: "A short summary"')
    .replace("status: draft", "status: published\npublished_at: 2026-09-20") +
  "Original body.";
const draft = {
  key: "content/public/writing/test.md",
  source,
  revision: 1,
  updatedAt: Date.now(),
  discardedAt: null,
  baseCommit: "a".repeat(40),
  baseFileHash: null,
};
const snapshot = {
  base: {
    source: newWritingSource("Original title"),
    commit: "a".repeat(40),
    fileHash: null,
  },
  draft,
  history: [draft],
  publication: null,
  publishing: "ready",
};
function response(data: unknown) {
  return jsonResponse(JSON.stringify(data));
}
async function mount(search = "", localPreview = true) {
  window.history.replaceState(null, "", `/content/writing/test${search}`);
  await act(async () => {
    root.render(
      <HomeEditor
        record={{ kind: "writing", id: "test" }}
        localPreview={localPreview}
      />,
    );
  });
  await act(async () => {
    await vi.waitFor(() =>
      expect(
        host.querySelector('textarea[aria-label="Test article body"]'),
      ).not.toBeNull(),
    );
  });
}
async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find(
    (el) =>
      el.textContent?.trim() === label ||
      el.getAttribute("aria-label") === label,
  );
  expect(button, label).toBeTruthy();
  await act(async () => {
    button!.click();
  });
}
/** Frequent panels are direct actions; only secondary actions use overflow. */
async function menuItem(label: string) {
  if (label === "Properties" || label === "History") return click(label);
  await act(async () => {
    (
      host.querySelector(
        'button[aria-label="More actions"]',
      ) as HTMLButtonElement
    ).click();
  });
  const item = [...document.querySelectorAll('[role="menuitem"]')].find(
    (node) => node.textContent?.trim() === label,
  ) as HTMLElement | undefined;
  expect(item, label).toBeTruthy();
  await act(async () => item!.click());
}
beforeEach(async () => {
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
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      return response(snapshot);
    }),
  );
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
});
it("keeps one editor bar and opens review as a nonmodal sibling with one Publish now", async () => {
  await mount("?view=review", false);
  const bar = host.querySelector(".editor-bar")!;
  expect(bar).not.toBeNull();
  // The bar's title is the page's only H1; the review sheet is titled by
  // its panel and names its diff section.
  expect(
    [...host.querySelectorAll("h1")].map((node) => node.textContent),
  ).toEqual(["Original title"]);
  const sheet = host.querySelector('[role="complementary"][aria-labelledby]')!;
  expect(sheet).not.toBeNull();
  expect(sheet.querySelector(".editor-revision-diff")).not.toBeNull();
  const saveStatus = host.querySelectorAll('[aria-label="Draft save status"]');
  expect(saveStatus).toHaveLength(1);
  expect(bar.contains(saveStatus[0]!)).toBe(true);
  const publish = [...host.querySelectorAll("button")].filter(
    (button) => button.textContent?.trim() === "Publish now",
  );
  expect(publish).toHaveLength(1);
  expect(sheet.contains(publish[0]!)).toBe(true);
  expect(publish[0]!.hasAttribute("aria-describedby")).toBe(false);
  expect(publish[0]!.hasAttribute("title")).toBe(false);
  // The open review has a distinct entry point.
  expect(
    [...bar.querySelectorAll("button")].some(
      (button) => button.textContent?.trim() === "Review open",
    ),
  ).toBe(true);
  expect(host.textContent).not.toContain(
    "Publishes this record’s source to GitHub and the website",
  );
});

it("shows an unchanged base without asserting a privately saved draft", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      response({
        ...snapshot,
        base: { ...snapshot.base, source },
        draft: null,
        history: [],
      }),
    ),
  );
  await mount("", false);
  const status = host.querySelector('[role="status"][data-save-state]');
  expect(status?.getAttribute("data-save-state")).toBe("unchanged");
  expect(status?.textContent).toBe("No changes");
  expect(host.textContent).not.toContain("Saved privately");
});

it.each([
  { localPreview: true, state: "saved-locally", label: "Saved locally" },
  { localPreview: false, state: "saved-privately", label: "Saved privately" },
])(
  "identifies an acknowledged $state revision",
  async ({ localPreview, state, label }) => {
    await mount("", localPreview);
    const status = host.querySelector('[role="status"][data-save-state]');
    expect(status?.getAttribute("data-save-state")).toBe(state);
    expect(status?.textContent).toBe(label);
    expect(status?.closest(".editor-bar")).not.toBeNull();
  },
);

it("does not mark newer buffered edits saved when an earlier save is acknowledged", async () => {
  let finish!: (value: Response) => void;
  let sourceSent = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/save")) {
        sourceSent = JSON.parse(init!.body as string).source;
        return new Promise<Response>((resolve) => (finish = resolve));
      }
      return response(snapshot);
    }),
  );
  await mount("", false);
  const title = host.querySelector(
    ".document-title textarea",
  ) as HTMLTextAreaElement;
  const typeTitle = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(title, value);
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const status = () => host.querySelector('[role="status"][data-save-state]');
  await typeTitle("First buffered title");
  expect(status()?.getAttribute("data-save-state")).toBe("changed");
  await click("Publish");
  await act(async () => {
    await vi.waitFor(() =>
      expect(sourceSent).toContain("First buffered title"),
    );
  });
  expect(["changed", "saving"]).toContain(
    status()?.getAttribute("data-save-state"),
  );
  await typeTitle("Newer buffered title");
  expect(status()?.getAttribute("data-save-state")).toBe("changed");
  await act(async () => {
    finish(
      response({
        ok: true,
        draft: { ...draft, source: sourceSent, revision: 2 },
        valid: true,
      }),
    );
  });
  expect(status()?.getAttribute("data-save-state")).toBe("changed");
  expect(status()?.textContent).toBe("Unsaved changes");
  expect(title.value).toBe("Newer buffered title");
});

it("submits the reviewed revision once with its exact source identities", async () => {
  let finish!: (value: Response) => void;
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/publish")) {
        posts.push(JSON.parse(init!.body as string));
        return new Promise<Response>((resolve) => (finish = resolve));
      }
      return response(snapshot);
    }),
  );
  await mount("?view=review", false);
  const publish = [...host.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Publish now",
  )!;
  await act(async () => {
    publish.click();
    publish.click();
    await vi.waitFor(() => expect(posts).toHaveLength(1));
  });
  const { publicationSourceHash } =
    await import("@anipotts/content/editorial/publication-contract");
  expect(posts[0]).toEqual({
    expectedRevision: 1,
    operationId: expect.any(String),
    discloseSource: true,
    reviewedSourceSha256: await publicationSourceHash(source),
    expectedBaselineSha256: await publicationSourceHash(snapshot.base.source),
    expectedPublicationId: null,
  });
  await act(async () => {
    finish(
      response({
        publication: {
          mode: "direct",
          id: "test-publication",
          phase: "validate",
          version: 1,
          attempts: 0,
          dueAt: 0,
          lease: null,
          leaseUntil: 0,
          blocked: null,
          checkpoint: {},
          publicationId: null,
          revision: 1,
          canCancel: true,
          queue: { pending: 1, position: null, head: null, alarmAt: null },
        },
      }),
    );
  });
  expect(publish.disabled).toBe(true);
  expect(host.textContent).toContain("Publication");
  expect(posts).toHaveLength(1);
});

it("preserves local publishing restrictions until transfer is released", async () => {
  await mount("?view=review", true);
  const publish = [...host.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Publish now",
  )!;
  expect(publish.disabled).toBe(true);
});

it("rejects publication when buffered edits no longer match the reviewed revision", async () => {
  const posts: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/publish")) posts.push(url);
      if (url.includes("/save"))
        return response({
          ok: true,
          draft: {
            ...draft,
            source: JSON.parse(init!.body as string).source,
            revision: 2,
          },
          valid: true,
        });
      return response(snapshot);
    }),
  );
  await mount("?view=review", false);
  const title = host.querySelector(
    ".document-title textarea",
  ) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(title, "Changed after review");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Publish now");
  expect(posts).toEqual([]);
  expect(host.textContent).toContain("The draft changed before publishing");
  expect(title.value).toBe("Changed after review");
});

it("keeps the local production navigation fallback in the menu without claiming transfer", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  await mount("?view=review", true);
  expect(
    [...host.querySelectorAll("button, a")].some(
      (el) => el.textContent?.trim() === "Open production editor",
    ),
  ).toBe(false);
  await act(async () => {
    (
      host.querySelector(
        'button[aria-label="More actions"]',
      ) as HTMLButtonElement
    ).click();
  });
  const fallback = [...document.querySelectorAll('[role="menuitem"]')].find(
    (item) => item.textContent?.includes("Open production editor"),
  ) as HTMLElement;
  // The item names itself; no description runs off the menu.
  expect(fallback.textContent).not.toContain("Download this local draft");
  await act(async () => fallback.click());
  expect(open).toHaveBeenCalledWith(
    "https://admin.anipotts.com/content/writing/test",
    "_blank",
    "noopener,noreferrer",
  );
});

it("groups document actions under labeled menu sections, not dividers", async () => {
  // Hold autosave so the committed edit stays unsaved while the menu is read.
  vi.spyOn(SaveScheduler.prototype, "changed").mockImplementation(() => {});
  await mount("", true);
  const title = host.querySelector(
    ".document-title textarea",
  ) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(title, "Unsaved title");
    title.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const openMenu = async () => {
    await act(async () => {
      (
        host.querySelector(
          'button[aria-label="More actions"]',
        ) as HTMLButtonElement
      ).click();
    });
    const menu = document.querySelector(
      '[role="menu"][aria-label="More actions"]',
    )!;
    expect(menu.querySelector('[role="separator"], hr')).toBeNull();
    return menu;
  };
  const sections = (menu: Element) =>
    [...menu.querySelectorAll('[role="group"]')].map((group) => [
      group.getAttribute("aria-label"),
      [...group.querySelectorAll('[role="menuitem"]')].map(
        (item) => item.querySelector("span > span")?.textContent,
      ),
    ]);
  // Frequent record panels stay directly accessible and do not duplicate in overflow.
  expect(host.querySelector('button[aria-label="Properties"]')).not.toBeNull();
  expect(host.querySelector('button[aria-label="History"]')).not.toBeNull();
  const inspect = ["Inspect", ["View source", "Compare with website"]];
  const draftActions = [
    "Open production editor",
    "Download Markdown source (plaintext)",
    "Import draft…",
  ];
  let menu = await openMenu();
  expect(sections(menu)).toEqual([inspect, ["Draft", draftActions]]);
  expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(5);
  // Leaving the editor tab commits the buffered title, so Save now appears.
  const viewSource = [...menu.querySelectorAll('[role="menuitem"]')].find(
    (item) => item.textContent === "View source",
  ) as HTMLElement;
  await act(async () => viewSource.click());
  menu = await openMenu();
  expect(sections(menu)).toEqual([
    inspect,
    ["Draft", [...draftActions, "Save now"]],
  ]);
  expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(6);
});

it("polls an unfinished publication only while the page is visible", async () => {
  let hidden = false;
  const visibility = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  const publication = {
    id: "test-publication",
    phase: "validate",
    version: 1,
    attempts: 0,
    dueAt: 0,
    lease: null,
    leaseUntil: 0,
    blocked: null,
    checkpoint: {},
  };
  const polls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("operationId=")) {
        polls.push(url);
        return response({ publication: { ...publication } });
      }
      return response({ ...snapshot, publication });
    }),
  );
  vi.useFakeTimers();
  try {
    await mount();
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    const setHidden = (value: boolean) =>
      act(async () => {
        hidden = value;
        document.dispatchEvent(new Event("visibilitychange"));
      });
    await advance(4000);
    expect(polls).toHaveLength(1);
    await setHidden(true);
    await advance(60000);
    expect(polls).toHaveLength(1);
    await setHidden(false);
    await advance(3999);
    expect(polls).toHaveLength(1);
    await advance(1);
    expect(polls).toHaveLength(2);
  } finally {
    vi.useRealTimers();
    if (visibility) Object.defineProperty(document, "hidden", visibility);
    else Reflect.deleteProperty(document, "hidden");
  }
});

it("releases an unread record error body and shows the load failure", async () => {
  const cancel = vi.fn(async () => undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      const failed = new Response("unavailable", { status: 503 });
      Object.defineProperty(failed, "body", { value: { cancel } });
      return failed;
    }),
  );
  window.history.replaceState(null, "", "/content/writing/test");
  await act(async () => {
    root.render(<HomeEditor record={{ kind: "writing", id: "test" }} />);
  });
  await act(async () => {
    await vi.waitFor(() =>
      expect(host.textContent).toContain("Couldn’t load this draft."),
    );
  });
  expect(cancel).toHaveBeenCalledOnce();
});

it.each(["verified", "superseded", "unverified"])(
  "announces only a confirmed current publication (%s)",
  async (mode) => {
    const { publicationSourceHash } =
      await import("@anipotts/content/editorial/publication-contract");
    const hash = await publicationSourceHash(source);
    const job = (phase: string) => ({
      sourceSha256: hash,
      id: "test-publication",
      mode: "direct",
      publicationId: "receipt",
      superseded: mode === "superseded",
      verifiedAt: mode === "unverified" ? null : 12345,
      phase,
      version: 1,
      attempts: 0,
      dueAt: 0,
      lease: null,
      leaseUntil: 0,
      blocked: null,
      checkpoint: {},
    });
    let finish!: (value: Response) => void;
    let phase = "verify";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/csrf")) return response({ csrf: "test-only" });
        if (url.includes("operationId="))
          return response({ publication: job(phase) });
        if (url.includes("/baseline") && phase === "live")
          return response({
            base: {
              ...snapshot.base,
              source,
              publicationId: "receipt",
              sourceSha256: hash,
            },
          });
        if (url.includes("/publish"))
          return new Promise<Response>((resolve) => (finish = resolve));
        return response(snapshot);
      }),
    );
    const events: CustomEvent[] = [];
    const listen = (event: Event) => events.push(event as CustomEvent);
    window.addEventListener(RECORD_SAVED_EVENT, listen);
    try {
      await mount("?view=review", false);
      const publish = [...host.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Publish now",
      )!;
      await act(async () => {
        publish.click();
        await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
      });
      vi.useFakeTimers();
      await act(async () => finish(response({ publication: job("validate") })));
      const advance = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      await advance(4000);
      expect(events).toHaveLength(0);
      phase = "live";
      await advance(4000);
      if (mode === "superseded" || mode === "unverified") {
        expect(events).toHaveLength(0);
        return;
      }
      await act(async () => {
        await vi.waitFor(() => expect(events).toHaveLength(1));
      });
      expect(events[0]!.detail).toMatchObject({
        record: { kind: "writing", id: "test" },
        title: "Original title",
        revision: 1,
        changesPending: false,
        publishedAt: expect.any(String),
      });
      await advance(60000);
      expect(events).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      window.removeEventListener(RECORD_SAVED_EVENT, listen);
    }
  },
);

it("updates the library row when a discarded draft is recovered", async () => {
  const discarded = { ...draft, discardedAt: Date.now() };
  const restored = { ...draft, revision: 2, updatedAt: Date.now() };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("restore"))
        return response({ ok: true, draft: restored });
      return response({ ...snapshot, draft: discarded, history: [discarded] });
    }),
  );
  const events: CustomEvent[] = [];
  const listen = (event: Event) => events.push(event as CustomEvent);
  window.addEventListener(RECORD_SAVED_EVENT, listen);
  try {
    await mount();
    await click("Recover draft");
    await act(async () => {
      await vi.waitFor(() => expect(events).toHaveLength(1));
    });
    expect(events[0]!.detail).toMatchObject({
      record: { kind: "writing", id: "test" },
      title: "Original title",
      revision: 2,
      changesPending: true,
    });
  } finally {
    window.removeEventListener(RECORD_SAVED_EVENT, listen);
  }
});

it("reconciles a lost submit response without creating another publication", async () => {
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/publish?")) {
        requests.push(JSON.parse(init!.body as string));
        throw new TypeError("network interrupted after acceptance");
      }
      if (url.includes("/publication?"))
        return response({
          publication: {
            mode: "direct",
            id: requests[0].operationId,
            phase: "validate",
            version: 0,
            attempts: 0,
            dueAt: 0,
            lease: null,
            leaseUntil: 0,
            blocked: null,
            checkpoint: {},
            publicationId: null,
            revision: 1,
            canCancel: true,
            queue: { pending: 1, position: null, head: null, alarmAt: null },
          },
        });
      return response(snapshot);
    }),
  );
  await mount("?view=review", false);
  await click("Publish now");
  await act(async () => {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  expect(requests).toHaveLength(1);
  expect(host.textContent).not.toContain("Couldn’t confirm publication");
  expect(
    host.querySelector('[aria-label="Publication progress"]')?.textContent,
  ).toContain("Publication queued; preparation has not started.");
  expect(
    [...host.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Publish now",
    )?.disabled,
  ).toBe(true);
});

it("prepares a new private revision when reviewing an identical cancelled publication", async () => {
  const requests: Record<string, unknown>[] = [];
  let saved = draft;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/save?")) {
        const input = JSON.parse(init!.body as string);
        saved = { ...draft, source: input.source, revision: 2 };
        expect(input.expectedRevision).toBe(1);
        return response({ ok: true, draft: saved, valid: true });
      }
      if (url.includes("/publish?")) {
        requests.push(JSON.parse(init!.body as string));
        return response({
          publication: {
            mode: "direct",
            id: "new-operation",
            revision: 2,
            phase: "validate",
            version: 0,
            attempts: 0,
            dueAt: 0,
            lease: null,
            leaseUntil: 0,
            blocked: null,
            checkpoint: {},
            publicationId: null,
            canCancel: true,
            queue: { pending: 1, position: null, head: null, alarmAt: null },
          },
        });
      }
      return response({
        ...snapshot,
        publication: {
          mode: "direct",
          id: "old-operation",
          revision: 1,
          phase: "cancelled",
          version: 1,
          attempts: 0,
          dueAt: 0,
          lease: null,
          leaseUntil: 0,
          blocked: null,
          checkpoint: {},
          publicationId: null,
          canCancel: false,
          queue: { pending: 0, position: null, head: null, alarmAt: null },
        },
      });
    }),
  );
  await mount("?view=review", false);
  await click("Publish now");
  await act(async () => {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
  });
  expect(saved.source).toBe(draft.source);
  expect(requests).toHaveLength(1);
  expect(requests[0].expectedRevision).toBe(2);
  expect(requests[0].operationId).not.toBe("old-operation");
});

it("direct publishing reviews the current public baseline and sends exact source identities without Git", async () => {
  const { publicationSourceHash } =
    await import("@anipotts/content/editorial/publication-contract");
  const publishedSource = source.replace(
    "status: draft",
    "status: published\npublished_at: 2026-09-20",
  );
  const currentSource = publishedSource.replace("Original body.", "New body.");
  const cmsBase = {
    source: publishedSource,
    baseCommit: "a".repeat(40),
    baseFileHash: "b".repeat(40),
    publicationId: "8d9c853e-21e7-4aeb-adf2-2bfc9d3fe0de",
  };
  let payload: any;
  const publication = {
    mode: "direct",
    id: "41a75aab-8666-4e76-ad26-0e227199cbde",
    phase: "validate",
    version: 0,
    attempts: 0,
    dueAt: Date.now(),
    lease: null,
    leaseUntil: 0,
    blocked: null,
    checkpoint: {},
    publicationId: null,
    revision: 1,
    queue: { pending: 1, position: null, head: null, alarmAt: Date.now() },
    canCancel: true,
  };
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/csrf")) return response({ csrf: "test-only" });
    if (url.includes("/baseline")) return response({ base: cmsBase });
    if (url.includes("/publish?")) {
      payload = JSON.parse(String(init?.body));
      return response({ publication });
    }
    return response({
      ...snapshot,
      base: cmsBase,
      draft: { ...draft, source: currentSource },
    });
  });
  vi.stubGlobal("fetch", fetcher);
  await mount("", false);
  await click("Publish");
  await click("Publish now");
  await act(async () => {
    await vi.waitFor(() => expect(payload).toBeDefined());
  });
  expect(payload).toMatchObject({
    expectedRevision: 1,
    expectedPublicationId: cmsBase.publicationId,
    expectedBaselineSha256: await publicationSourceHash(publishedSource),
    reviewedSourceSha256: await publicationSourceHash(currentSource),
  });
  expect(fetcher.mock.calls.some(([url]) => url.includes("/baseline"))).toBe(
    true,
  );
  expect(host.textContent).not.toContain("GitHub");
});

it("explains a known direct publisher refusal instead of claiming an ambiguous send", async () => {
  const publishedSource = source.replace(
    "status: draft",
    "status: published\npublished_at: 2026-09-20",
  );
  const cmsBase = {
    ...snapshot.base,
    source: publishedSource,
    publicationId: null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline")) return response({ base: cmsBase });
      if (url.includes("/publish?"))
        return jsonResponse(JSON.stringify({ error: "revision_conflict" }), {
          status: 409,
        });
      if (url.includes("/publication?")) return response({ publication: null });
      return response({
        ...snapshot,
        base: cmsBase,
        draft: {
          ...draft,
          source: publishedSource.replace("Original body.", "Changed body."),
        },
      });
    }),
  );
  await mount("", false);
  await click("Publish");
  await click("Publish now");
  await act(async () => {
    await vi.waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([url]) => String(url).includes("/publication?")),
      ).toBe(true),
    );
  });
  expect(host.textContent).toContain(
    "The saved draft changed. Review the latest revision before publishing.",
  );
  expect(host.textContent).not.toContain("Couldn’t confirm publication");
});

it("shows actionable preflight diagnostics without claiming a publication started", async () => {
  const publishedSource = source.replace(
    "status: draft",
    "status: published\npublished_at: 2026-09-20",
  );
  const cmsBase = {
    ...snapshot.base,
    source: publishedSource,
    publicationId: null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline")) return response({ base: cmsBase });
      if (url.includes("/publish?"))
        return jsonResponse(
          JSON.stringify({
            error: "invalid_snapshot",
            issues: [
              {
                record: { kind: "writing", id: "test" },
                field: "project",
                code: "unknown_project_reference",
              },
            ],
          }),
          {
            status: 409,
          },
        );
      if (url.includes("/publication?")) return response({ publication: null });
      return response({
        ...snapshot,
        base: cmsBase,
        draft: {
          ...draft,
          source: publishedSource.replace("Original body.", "Changed body."),
        },
      });
    }),
  );
  await mount("", false);
  await click("Publish");
  await click("Publish now");
  await act(async () => {
    await vi.waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([url]) => String(url).includes("/publication?")),
      ).toBe(true),
    );
  });
  expect(host.textContent).toContain("Publication was not started.");
  expect(host.textContent).not.toContain("Couldn’t confirm publication");
  expect(host.textContent).toContain("Choose an existing project");
  expect(
    [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Publish now",
    )?.disabled,
  ).toBe(true);
  expect(host.textContent).toContain("Review again");
  await act(async () => {
    (
      host.querySelector(
        '[aria-label="Publication issues"] a',
      ) as HTMLAnchorElement
    ).click();
  });
  expect(host.querySelector('[aria-label="Reviewed source"]')).toBeNull();
  expect(host.textContent).toContain("Source");
});

it("blocks unsupported direct publication before submission while retaining the draft", async () => {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requests.push(url);
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      return response({
        ...snapshot,
        draft: {
          ...draft,
          source: draft.source.replace(/status: [^\n]+/, "status: scheduled"),
        },
      });
    }),
  );
  await mount("?view=review", false);
  expect(host.textContent).toContain("scheduling is not available yet");
  const approve = [...host.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Publish now",
  );
  expect(approve).toBeTruthy();
  expect(approve?.disabled).toBe(true);
  expect(requests.some((url) => url.includes("approve-publication"))).toBe(
    false,
  );
});

it("labels an activated retry as verification", async () => {
  const publication = {
    mode: "direct",
    id: "existing-operation",
    phase: "verify",
    version: 1,
    attempts: 1,
    dueAt: 0,
    lease: null,
    leaseUntil: 0,
    blocked: "verification_incomplete",
    checkpoint: {},
    publicationId: "existing-receipt",
    verifiedAt: null,
    superseded: false,
    revision: 1,
    canCancel: false,
    queue: { pending: 1, position: 1, head: null, alarmAt: null },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      return response({ ...snapshot, publication });
    }),
  );
  await mount("?panel=publication", false);
  expect(host.textContent).toContain("Retry verification");
  expect(host.textContent).not.toContain("Retry publishing");
});

it("unpublishes a public piece only after a compact confirmation, bound to the server's public source", async () => {
  const { publicationSourceHash } =
    await import("@anipotts/content/editorial/publication-contract");
  const { unpublishedSource } = await import("../../lib/editorial-visibility");
  const publishedSource = source.replace(
    "status: draft",
    "status: published\npublished_at: 2026-09-20",
  );
  const cmsBase = {
    source: publishedSource,
    baseCommit: "a".repeat(40),
    baseFileHash: "b".repeat(40),
    publicationId: "published-receipt",
    sourceSha256: await publicationSourceHash(publishedSource),
    inventoryVersion: 3,
  };
  let payload: Record<string, unknown> | undefined;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/csrf")) return response({ csrf: "test-only" });
    if (url.includes("/baseline")) return response({ base: cmsBase });
    if (url.includes("/unpublish?")) {
      payload = JSON.parse(String(init?.body));
      return jsonResponse(
        JSON.stringify({
          publication: {
            mode: "direct",
            action: "unpublish",
            id: payload!.operationId,
            phase: "validate",
            version: 0,
            attempts: 1,
            dueAt: 0,
            lease: null,
            leaseUntil: 0,
            blocked: null,
            checkpoint: {},
            publicationId: null,
            sourceSha256: payload!.reviewedSourceSha256,
            baselineSha256: payload!.expectedBaselineSha256,
            inventoryVersion: null,
            verifiedAt: null,
            superseded: false,
            revision: 1,
            canCancel: true,
            queue: { pending: 1, position: null, head: null, alarmAt: null },
          },
        }),
        { status: 202 },
      );
    }
    if (url.includes("/publication?")) return response({ publication: null });
    return response({
      ...snapshot,
      base: cmsBase,
      draft: { ...draft, source: publishedSource },
    });
  });
  vi.stubGlobal("fetch", fetcher);
  await mount("", false);
  expect(host.textContent).not.toContain("Unpublish this piece?");
  await menuItem("Unpublish");
  // Opening the confirmation sends nothing.
  expect(fetcher.mock.calls.some(([url]) => url.includes("/unpublish?"))).toBe(
    false,
  );
  expect(host.textContent).toContain("Unpublish this piece?");
  // A title and two buttons, no explanation.
  expect(host.textContent).not.toContain("its page returns not found");
  await click("Keep it published");
  expect(host.textContent).not.toContain("Unpublish this piece?");
  await menuItem("Unpublish");
  const confirm = [...host.querySelectorAll("button")].filter(
    (button) => button.textContent?.trim() === "Unpublish",
  );
  // Unpublish lives in the overflow; the only button is the confirmation's.
  expect(confirm).toHaveLength(1);
  await act(async () => {
    confirm.at(-1)!.click();
  });
  await act(async () => {
    await vi.waitFor(() => expect(payload).toBeDefined());
  });
  expect(payload).toMatchObject({
    expectedPublicationId: "published-receipt",
    expectedBaselineSha256: await publicationSourceHash(publishedSource),
    reviewedSourceSha256: await publicationSourceHash(
      unpublishedSource({ kind: "writing", id: "test" }, publishedSource),
    ),
  });
  // No draft or public text travels with an unpublish, only hashes.
  expect(payload).not.toHaveProperty("source");
  expect(payload).not.toHaveProperty("baselineSource");
  await act(async () => {
    await vi.waitFor(() =>
      expect(host.textContent).toContain(
        "Preparing to take this off the website.",
      ),
    );
  });
  expect(host.textContent).not.toContain("Unpublish this piece?");
});

it("gives a republish after an unpublish its own operation", async () => {
  const { unpublishedSource } = await import("../../lib/editorial-visibility");
  const hidden = unpublishedSource({ kind: "writing", id: "test" }, source);
  let base = {
    source: hidden,
    baseCommit: "a".repeat(40),
    baseFileHash: "b".repeat(40),
    publicationId: "receipt-0",
  };
  const operations = new Map<string, { input: string; publication: unknown }>();
  const sent: { action: string; operationId: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline")) return response({ base });
      const action = /\/(publish|unpublish)\?/.exec(url)?.[1];
      if (action) {
        const { operationId, ...input } = JSON.parse(String(init!.body));
        sent.push({ action, operationId });
        const previous = operations.get(operationId);
        // direct-publisher.ts start(): same id, different input is refused.
        if (previous && previous.input !== JSON.stringify(input))
          return jsonResponse(
            JSON.stringify({ error: "idempotency_key_reused" }),
            { status: 409 },
          );
        const publicationId = `receipt-${sent.length}`;
        const publication = {
          mode: "direct",
          action,
          id: operationId,
          phase: "live",
          version: 1,
          attempts: 1,
          dueAt: 0,
          lease: null,
          leaseUntil: 0,
          blocked: null,
          checkpoint: {},
          publicationId,
          sourceSha256: input.reviewedSourceSha256,
          baselineSha256: input.expectedBaselineSha256,
          inventoryVersion: sent.length,
          verifiedAt: 1000 + sent.length,
          superseded: false,
          revision: input.expectedRevision,
          canCancel: false,
          queue: null,
        };
        operations.set(operationId, {
          input: JSON.stringify(input),
          publication,
        });
        base = {
          ...base,
          publicationId,
          source: action === "publish" ? source : hidden,
        };
        return jsonResponse(JSON.stringify({ publication }), { status: 202 });
      }
      if (url.includes("/publication?")) {
        const id = new URL(url, location.origin).searchParams.get(
          "operationId",
        )!;
        return response({
          publication: operations.get(id)?.publication ?? null,
        });
      }
      return response({ ...snapshot, base });
    }),
  );
  const settle = async () => {
    for (let pass = 0; pass < 6; pass++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
  };
  await mount("", false);
  await click("Publish again");
  await settle();
  await click("Publish now");
  await settle();
  await click("Review open");
  await menuItem("Unpublish");
  await click("Unpublish");
  await settle();
  await click("Publish again");
  await settle();
  await click("Publish now");
  await settle();
  expect(sent.map(({ action }) => action)).toEqual([
    "publish",
    "unpublish",
    "publish",
  ]);
  expect(sent[2]!.operationId).not.toBe(sent[0]!.operationId);
  expect(base.source).toContain("status: published");
});

it("offers Publish again, not Unpublish, while a piece is hidden from the website", async () => {
  const { publicationSourceHash } =
    await import("@anipotts/content/editorial/publication-contract");
  const publishedSource = source.replace(
    "status: draft",
    "status: published\npublished_at: 2026-09-20",
  );
  const hiddenSource = publishedSource.replace(
    "status: published",
    "status: draft",
  );
  const hiddenBase = {
    source: hiddenSource,
    baseCommit: "a".repeat(40),
    baseFileHash: "c".repeat(40),
    publicationId: "unpublish-receipt",
    sourceSha256: await publicationSourceHash(hiddenSource),
    inventoryVersion: 4,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline")) return response({ base: hiddenBase });
      if (url.includes("/publication?")) return response({ publication: null });
      return response({
        ...snapshot,
        base: hiddenBase,
        draft: { ...draft, source: publishedSource },
      });
    }),
  );
  await mount("", false);
  // The bar's Publish again says it; no line narrates it.
  expect(host.textContent).not.toContain("Hidden from the website.");
  const labels = [...host.querySelectorAll("button")].map((button) =>
    button.textContent?.trim(),
  );
  expect(labels).toContain("Publish again");
  expect(labels).not.toContain("Unpublish");
  expect(labels).not.toContain("Publish");
  await click("Publish again");
  expect(host.textContent).toContain("Publish now");
});

it("allows unchanged seed source to be saved and reviewed for its first publication", async () => {
  const seed = {
    source,
    baseCommit: "seed",
    baseFileHash: "seed-hash",
    publicationId: null,
  };
  const saved = {
    ...draft,
    source,
    revision: 1,
    baseCommit: "seed",
    baseFileHash: "seed-hash",
  };
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes("/csrf")) return response({ csrf: "test-only" });
    if (url.includes("/baseline")) return response({ base: seed });
    if (url.includes("/save")) {
      expect(JSON.parse(options!.body as string).source).toBe(source);
      return response({ ok: true, draft: saved });
    }
    return response({
      ...snapshot,
      base: seed,
      draft: null,
      history: [],
      nextBeforeRevision: null,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  await mount("", false);
  const publish = [...host.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Publish",
  )!;
  expect(publish.disabled).toBe(false);
  expect(host.querySelector('[aria-label="Open on site"]')).toBeNull();
  await click("Publish");
  await act(async () => {
    await vi.waitFor(() =>
      expect(host.querySelector(".editor-review")?.textContent).not.toContain(
        "Waiting for the latest saved revision",
      ),
    );
  });
  expect(
    fetcher.mock.calls.filter(([url]) => url.includes("/save")),
  ).toHaveLength(1);
  const publishNow = [...host.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Publish now",
  )!;
  expect(publishNow.disabled).toBe(false);
  expect(host.textContent).not.toContain("There are no changes to publish.");
});

it.each([
  {
    mode: "current",
    revision: 1,
    verifiedAt: 1000,
    blocked: null,
    label: "Verified live",
    quiet: true,
  },
  {
    mode: "older",
    revision: 0,
    verifiedAt: 1000,
    blocked: null,
    label: "Saved privately",
    quiet: true,
  },
  {
    mode: "unverified",
    revision: 1,
    verifiedAt: null,
    blocked: null,
    label: "Saved privately",
    quiet: false,
  },
  {
    mode: "blocked",
    revision: 1,
    verifiedAt: 1000,
    blocked: "verification_failed",
    label: "Saved privately",
    quiet: false,
  },
])(
  "keeps one calm editor status without hiding $mode publication problems",
  async (scenario) => {
    const publication = {
      mode: "direct",
      action: "publish",
      id: "verified-synthetic",
      phase: "live",
      revision: scenario.revision,
      publicationId: "receipt",
      verifiedAt: scenario.verifiedAt,
      blocked: scenario.blocked,
      superseded: false,
      attempts: 1,
      version: 1,
      dueAt: 0,
      lease: null,
      leaseUntil: 0,
      checkpoint: {},
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/csrf")) return response({ csrf: "test-only" });
        return response({ ...snapshot, publication });
      }),
    );
    await mount("", false);
    expect(host.querySelector(".editor-save-status")?.textContent).toBe(
      scenario.label,
    );
    expect(
      host.textContent?.includes(
        "Your changes were verified on the live website.",
      ),
    ).toBe(false);
    if (!scenario.quiet) {
      expect(host.querySelectorAll('[role="status"]').length).toBeGreaterThan(
        1,
      );
      expect(host.textContent).toContain("verification");
    }
    await menuItem("Publication details");
    expect(host.textContent).toContain("Prepare");
    expect(host.textContent).toContain("Publish");
    expect(host.textContent).toContain("Verify");
  },
);

it.each([false, true])(
  "reconciles verified publication without replacing the current draft (newer=%s)",
  async (newer) => {
    const { publicationSourceHash } =
      await import("@anipotts/content/editorial/publication-contract");
    const savedSource = newer
      ? source.replace("Original title", "Newer private title")
      : source;
    const hash = await publicationSourceHash(source);
    const live = {
      id: "completed",
      mode: "direct",
      revision: 1,
      phase: "live",
      publicationId: "verified-receipt",
      verifiedAt: 12345,
      blocked: null,
      superseded: false,
      sourceSha256: hash,
      checkpoint: {},
      attempts: 1,
      dueAt: 0,
      lease: null,
      leaseUntil: 0,
      version: 2,
      queue: { pending: 0, position: null, head: null, alarmAt: null },
    };
    const base = {
      ...snapshot.base,
      source,
      publicationId: "verified-receipt",
      sourceSha256: hash,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/csrf")) return response({ csrf: "test-only" });
        if (url.includes("/baseline")) return response({ base });
        return response({
          ...snapshot,
          publication: live,
          draft: { ...draft, source: savedSource, revision: newer ? 2 : 1 },
        });
      }),
    );
    const events: CustomEvent[] = [];
    const listen = (event: Event) => events.push(event as CustomEvent);
    window.addEventListener(RECORD_SAVED_EVENT, listen);
    try {
      await mount("?view=review", false);
      await act(async () => {
        await vi.waitFor(() => expect(events.length).toBe(1));
      });
      expect(events[0].detail.changesPending).toBe(newer);
      if (!newer)
        expect(events[0].detail.publishedAt).toBe(
          new Date(live.verifiedAt).toISOString(),
        );
      expect(
        host.querySelector('textarea[aria-label="Test article body"]'),
      ).not.toBeNull();
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      if (newer) {
        expect(host.textContent).toContain("newer changes not published");
        expect(
          host
            .querySelector('textarea[aria-label="Writing title"]')
            ?.getAttribute("value") ?? host.textContent,
        ).not.toContain("Refreshing published comparison");
        if (
          [...host.querySelectorAll("button")].some(
            (button) => button.textContent?.trim() === "Retry review",
          )
        )
          await click("Retry review");
        expect(
          host.querySelector('[aria-label="Reviewed source"]')?.textContent,
        ).toContain("Newer private title");
      } else {
        const published = [...host.querySelectorAll("button")].filter(
          (button) => button.textContent?.trim() === "Published",
        );
        expect(published.length).toBeGreaterThan(0);
        expect(published.every((button) => button.disabled)).toBe(true);
      }
    } finally {
      window.removeEventListener(RECORD_SAVED_EVENT, listen);
    }
  },
);

async function completedPublication(publishedSource = source) {
  const { publicationSourceHash } =
    await import("@anipotts/content/editorial/publication-contract");
  return {
    id: "guarded-completion",
    mode: "direct",
    revision: 1,
    phase: "live",
    publicationId: "guarded-receipt",
    verifiedAt: 12345,
    blocked: null,
    superseded: false,
    sourceSha256: await publicationSourceHash(publishedSource),
    checkpoint: {},
    attempts: 1,
    dueAt: 0,
    lease: null,
    leaseUntil: 0,
    version: 2,
    queue: { pending: 0, position: null, head: null, alarmAt: null },
  };
}

it("keeps comparison retry reachable after a failed background reconciliation", async () => {
  const publication = await completedPublication();
  const base = {
    ...snapshot.base,
    source,
    publicationId: publication.publicationId,
  };
  let available = false;
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes("/csrf")) return response({ csrf: "test-only" });
    if (url.includes("/baseline"))
      return available
        ? response({ base })
        : jsonResponse("{}", { status: 500 });
    return response({ ...snapshot, publication });
  });
  vi.stubGlobal("fetch", fetcher);
  await mount("", false);
  await act(async () => {
    await vi.waitFor(() =>
      expect(
        fetcher.mock.calls.some(([url]) => url.includes("/baseline")),
      ).toBe(true),
    );
  });
  const trigger = [
    ...host.querySelectorAll<HTMLButtonElement>(".editor-bar button"),
  ].find((button) => button.textContent?.trim() === "Publish")!;
  expect(trigger.disabled).toBe(false);
  await click("Publish");
  expect(host.textContent).toContain("Retry comparison");
  available = true;
  await click("Retry comparison");
  await vi.waitFor(async () => {
    await act(async () => {
      await Promise.resolve();
    });
    expect(host.textContent).toContain("There are no changes to publish.");
  });
  expect(host.textContent).not.toContain(
    "Waiting for the latest saved revision",
  );
});

it("rejects an unrelated baseline for a visibility-changing completion", async () => {
  const hiddenSource = source.replace("status: published", "status: draft");
  const publication = {
    ...(await completedPublication(hiddenSource)),
    action: "unpublish",
  };
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes("/csrf")) return response({ csrf: "test-only" });
    if (url.includes("/baseline"))
      return response({
        base: {
          ...snapshot.base,
          source: hiddenSource,
          publicationId: "unrelated-receipt",
        },
      });
    return response({
      ...snapshot,
      base: { ...snapshot.base, source, publicationId: "previous-receipt" },
      publication,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  await mount("", false);
  await click("Publish");
  await act(async () => {
    await vi.waitFor(() =>
      expect(host.textContent).toContain(
        "Couldn’t refresh the published comparison",
      ),
    );
  });
  expect(host.textContent).not.toContain("Publish again");
  expect(host.textContent).toContain("Retry comparison");
});

it("does not clear pending evidence while a rich-text buffer is dirty", async () => {
  const publication = await completedPublication();
  let finish!: (response: Response) => void;
  const baseline = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline")) return baseline;
      return response({ ...snapshot, publication });
    }),
  );
  const events: CustomEvent[] = [];
  const listen = (event: Event) => events.push(event as CustomEvent);
  window.addEventListener(RECORD_SAVED_EVENT, listen);
  try {
    await mount("", false);
    const body = host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Test article body"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(body, "Newer buffered body");
      body.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      finish(
        response({
          base: {
            ...snapshot.base,
            source,
            publicationId: publication.publicationId,
          },
        }),
      );
      await baseline;
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(body.value).toBe("Newer buffered body");
    expect(events.some((event) => event.detail.changesPending === false)).toBe(
      false,
    );
  } finally {
    window.removeEventListener(RECORD_SAVED_EVENT, listen);
  }
});

it("reports a verified unpublish as hidden while retaining the private draft", async () => {
  const hiddenSource = source.replace("status: published", "status: draft");
  const publication = {
    ...(await completedPublication(hiddenSource)),
    action: "unpublish",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline"))
        return response({
          base: {
            ...snapshot.base,
            source: hiddenSource,
            publicationId: publication.publicationId,
          },
        });
      return response({
        ...snapshot,
        base: { ...snapshot.base, source, publicationId: "previous-receipt" },
        publication,
      });
    }),
  );
  await mount("?view=review", false);
  expect(host.textContent).toContain(
    "Hidden from website; private draft retained",
  );
  expect(host.querySelector(".editor-published-state")).toBeNull();
  expect(
    host.querySelector('textarea[aria-label="Test article body"]'),
  ).not.toBeNull();
});

it("accepts a later explicit baseline after the observed completion was reconciled", async () => {
  const publication = await completedPublication();
  let baseline = {
    ...snapshot.base,
    source,
    publicationId: publication.publicationId,
  };
  const savedSource = source.replace("Original title", "Newer private title");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/csrf")) return response({ csrf: "test-only" });
      if (url.includes("/baseline")) return response({ base: baseline });
      return response({
        ...snapshot,
        base: baseline,
        draft: { ...draft, source: savedSource, revision: 2 },
        publication,
      });
    }),
  );
  const events: CustomEvent[] = [];
  const listen = (event: Event) => events.push(event as CustomEvent);
  window.addEventListener(RECORD_SAVED_EVENT, listen);
  try {
    await mount("", false);
    await act(async () => {
      await vi.waitFor(() => expect(events.length).toBe(1));
    });
    baseline = {
      ...baseline,
      publicationId: "another-tab-receipt",
      source: source.replace("Original title", "Another tab title"),
    };
    await click("Publish");
    expect(host.textContent).not.toContain("Couldn’t prepare this review");
    expect(host.textContent).not.toContain("Refreshing published comparison");
    expect(
      [...host.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Publish now",
      )?.disabled,
    ).toBe(false);
  } finally {
    window.removeEventListener(RECORD_SAVED_EVENT, listen);
  }
});
