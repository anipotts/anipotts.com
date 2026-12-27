import { jsonResponse } from "../../lib/test-json-response";
// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
// Transform the shared SDK/Astryx graph during collection, before timed setup.
import "./NewWriting";
let AdminUIProvider: typeof import("../workspace/AdminUI").AdminUIProvider;
let NewWriting: typeof import("./NewWriting").NewWriting;
import { RECORD_CREATED_EVENT } from "../../lib/editorial-inventory-events";
import {
  clearEditorialBrowserState,
  logoutGenerationKey,
} from "../../lib/editorial-logout";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;
async function render() {
  await act(async () => {
    root.render(
      <AdminUIProvider enabled mode="light">
        <NewWriting />
      </AdminUIProvider>,
    );
  });
}
/** The title: the create page's first, large field. */
const titleField = () => host.querySelector("textarea")!;
async function type(value: string) {
  const input = titleField();
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(async () => {
  vi.resetModules();
  ({ AdminUIProvider } = await import("../workspace/AdminUI"));
  ({ NewWriting } = await import("./NewWriting"));
  // The title grows with its text.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    })),
  );
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: async (_key: string, _options: unknown, task: () => unknown) =>
        task(),
    },
  });
  localStorage.clear();
  sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it.each(["writing", "work"] as const)(
  "keeps server-rendered %s creation inputs disabled until hydration",
  async (recordKind) => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const page = (
      <AdminUIProvider enabled mode="light">
        <NewWriting recordKind={recordKind} />
      </AdminUIProvider>
    );
    act(() => root.unmount());
    host.innerHTML = renderToString(page);
    expect(titleField().disabled).toBe(true);
    expect(createButton().disabled).toBe(true);
    expect(
      host.querySelector<HTMLButtonElement>(
        'button[aria-label="Edit address"]',
      )!.disabled,
    ).toBe(true);
    titleField().focus();
    expect(document.activeElement).not.toBe(titleField());
    await act(async () => {
      root = hydrateRoot(host, page);
    });
    expect(titleField().disabled).toBe(false);
    expect(
      host.querySelector<HTMLButtonElement>(
        'button[aria-label="Edit address"]',
      )!.disabled,
    ).toBe(false);
    await type("Ready after hydration");
    expect(titleField().value).toBe("Ready after hydration");
    expect(host.querySelector(".editor-address-path")!.textContent).toBe(
      `/${recordKind === "work" ? "work" : "writing"}/ready-after-hydration`,
    );
    expect(createButton().disabled).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it.each([true, false])(
  "focuses the ready title only for a hardware pointer (fine=%s)",
  async (fine) => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: fine,
        addEventListener() {},
        removeEventListener() {},
      })),
    );
    const focusReadiness: boolean[] = [];
    const nativeFocus = HTMLTextAreaElement.prototype.focus;
    vi.spyOn(HTMLTextAreaElement.prototype, "focus").mockImplementation(
      function (this: HTMLTextAreaElement) {
        focusReadiness.push(!this.disabled);
        nativeFocus.call(this);
      },
    );
    await render();
    expect(titleField().disabled).toBe(false);
    expect(focusReadiness).toEqual(fine ? [true] : []);
    if (fine) expect(document.activeElement).toBe(titleField());
    else expect(document.activeElement).not.toBe(titleField());
  },
);

it("clears the form on same-tab logout", async () => {
  await render();
  await type("Private title");
  await act(async () => {
    await clearEditorialBrowserState(localStorage);
  });
  expect(titleField()).toBeNull();
  expect(host.textContent).toContain("Session ended");
});
it("handles another tab's logout and ignores unrelated storage events", async () => {
  await render();
  await type("Private title");
  act(() =>
    window.dispatchEvent(new StorageEvent("storage", { key: "theme" })),
  );
  expect(titleField().value).toBe("Private title");
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", { key: logoutGenerationKey }),
    ),
  );
  expect(titleField()).toBeNull();
});
it("blocks duplicate submissions and stops creation when logout happens during CSRF fetch", async () => {
  let resolve!: (value: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  await render();
  await type("Private title");
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => {
    await clearEditorialBrowserState(localStorage);
  });
  await act(async () =>
    resolve(jsonResponse(JSON.stringify({ csrf: "test" }), { status: 200 })),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("retains creation operation identity after an ambiguous network failure", async () => {
  const ids: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url.includes("csrf"))
        return jsonResponse(JSON.stringify({ csrf: "test" }), { status: 200 });
      ids.push(JSON.parse(options!.body as string).requestId);
      throw new TypeError("Network unavailable");
    }),
  );
  await render();
  await type("Retry me");
  for (let count = 0; count < 2; count++) {
    await act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(ids[1]);
  expect(titleField().value).toBe("Retry me");
});

it("locks creation without offering plaintext download when storage denial prevents session admission", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new Error("synthetic storage unavailable");
  });
  await render();
  expect(titleField()).toBeNull();
  expect(host.textContent).toContain("Session ended");
  expect(fetcher).not.toHaveBeenCalled();
});

it("announces the created draft so open libraries list it without a reload", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("csrf"))
        return jsonResponse(JSON.stringify({ csrf: "test" }), { status: 200 });
      return jsonResponse(
        JSON.stringify({
          ok: true,
          draft: {
            key: "content/public/writing/fresh-idea.md",
            source: "---\ntitle: Fresh idea\n---\n",
            revision: 1,
            updatedAt: Date.parse("2026-09-12T03:00:00Z"),
            discardedAt: null,
            basePublicationId: null,
            baseSourceSha256: "a".repeat(64),
          },
        }),
        { status: 201 },
      );
    }),
  );
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    assign,
  });
  const events: CustomEvent[] = [];
  const listen = (event: Event) => events.push(event as CustomEvent);
  window.addEventListener(RECORD_CREATED_EVENT, listen);
  try {
    await render();
    await type("Fresh idea");
    await act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      await vi.waitFor(() => expect(assign).toHaveBeenCalled());
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toEqual({
      record: { kind: "writing", id: "fresh-idea" },
      title: "Fresh idea",
      summary: "",
      revision: 1,
      updatedAt: "2026-09-12T03:00:00.000Z",
    });
    expect(assign).toHaveBeenCalledWith("/content/writing/fresh-idea");
  } finally {
    window.removeEventListener(RECORD_CREATED_EVENT, listen);
    vi.restoreAllMocks();
  }
});

it("keeps project input separate and creates with project identity", async () => {
  await render();
  await type("Article retained");
  await act(async () => root.render(<NewWriting recordKind="work" />));
  expect(titleField().value).toBe("");
  expect(host.textContent).toContain("Project address");
  await type("New project");
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("csrf"))
        return jsonResponse(JSON.stringify({ csrf: "test" }));
      return jsonResponse(JSON.stringify({ ok: false }), { status: 409 });
    }),
  );
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  // Every address the title could have is taken, so the author picks one.
  await vi.waitFor(() =>
    expect(host.textContent).toContain("A project already uses this address"),
  );
  const tried = calls.filter((url) => url.includes("/create"));
  expect(tried).toHaveLength(9);
  expect(tried.slice(0, 2)).toEqual([
    "/api/editorial/create?kind=work&id=new-project",
    "/api/editorial/create?kind=work&id=new-project-2",
  ]);
});

it("numbers the address of a title used before, unless the author wrote it", async () => {
  const onCreated = vi.fn();
  const taken = new Set(["my-week", "mine"]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("csrf"))
        return jsonResponse(JSON.stringify({ csrf: "test" }));
      const free = !taken.has(new URL(url, "http://a").searchParams.get("id")!);
      return jsonResponse(JSON.stringify({ ok: free }), {
        status: free ? 201 : 409,
      });
    }),
  );
  await act(async () => root.render(<NewWriting onCreated={onCreated} />));
  await type("My week");
  await act(async () => {
    createButton().click();
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
  });
  expect(onCreated).toHaveBeenCalledWith({ kind: "writing", id: "my-week-2" });

  onCreated.mockClear();
  act(() => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<NewWriting onCreated={onCreated} />));
  await type("Something");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Edit address"]')!
      .click(),
  );
  const address = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(address, "mine");
    address.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    createButton().click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(onCreated).not.toHaveBeenCalled();
  expect(host.textContent).toContain("An article already uses this address");
});

it.each(["network", "malformed"])(
  "reports an unconfirmed %s creation without exposing transport errors or losing retry identity",
  async (failure) => {
    const ids: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options?: RequestInit) => {
        if (url.includes("csrf"))
          return jsonResponse(JSON.stringify({ csrf: "test" }));
        ids.push(JSON.parse(options!.body as string).requestId);
        if (failure === "network")
          throw new Error("PRIVATE transport diagnostic");
        return new Response("PRIVATE invalid response", { status: 200 });
      }),
    );
    await render();
    await type("Keep this draft");
    for (let attempt = 0; attempt < 2; attempt++) {
      await act(async () => {
        host
          .querySelector("form")!
          .dispatchEvent(
            new Event("submit", { bubbles: true, cancelable: true }),
          );
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(host.textContent).toContain("Couldn’t confirm draft creation");
      expect(host.textContent).not.toContain("PRIVATE");
      expect(host.textContent).not.toContain("Draft not created");
      expect(titleField().value).toBe("Keep this draft");
    }
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  },
);

const createButton = () =>
  Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    (button) => button.textContent === "Start writing",
  )!;

it("shows explicit creation while typing and sends nothing on an incidental blur", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await render();
  expect(createButton().disabled).toBe(true);
  await type("Unfinished idea");
  expect(createButton().disabled).toBe(false);
  await act(async () => {
    titleField().focus();
    titleField().blur();
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(["writing", "work"] as const)(
  "creates a private %s draft through the visible button using its generated address",
  async (recordKind) => {
    const onCreated = vi.fn();
    const fetcher = vi.fn(async (url: string) =>
      jsonResponse(
        JSON.stringify(url.includes("csrf") ? { csrf: "test" } : { ok: true }),
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    await act(async () =>
      root.render(<NewWriting recordKind={recordKind} onCreated={onCreated} />),
    );
    await type("Fresh draft");
    await act(async () => {
      createButton().click();
      await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
    });
    expect(onCreated).toHaveBeenCalledWith({
      kind: recordKind,
      id: "fresh-draft",
    });
    expect(fetcher.mock.calls[1]![0]).toBe(
      `/api/editorial/create?kind=${recordKind}&id=fresh-draft`,
    );
  },
);

it("retains a custom address when title changes and Enter submits explicitly", async () => {
  const onCreated = vi.fn();
  const fetcher = vi.fn(async (url: string) =>
    jsonResponse(
      JSON.stringify(url.includes("csrf") ? { csrf: "test" } : { ok: true }),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  await act(async () => root.render(<NewWriting onCreated={onCreated} />));
  await type("Original name");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Edit address"]')!
      .click(),
  );
  const address = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(address, "Custom address");
    address.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await type("New title");
  expect(address.value).toBe("custom-address");
  expect(fetcher).not.toHaveBeenCalled();
  await act(async () => {
    titleField().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
  });
  expect(onCreated).toHaveBeenCalledWith({
    kind: "writing",
    id: "custom-address",
  });
  expect(fetcher.mock.calls[1]![0]).toBe(
    "/api/editorial/create?kind=writing&id=custom-address",
  );
});

it("leaves browser copies from older releases untouched", async () => {
  const key = "editorial-recovery:v3:legacy-example";
  localStorage.setItem(key, "opaque existing encrypted copy");
  await render();
  expect(titleField().disabled).toBe(false);
  await type("A new server draft");
  expect(host.textContent).not.toContain("browser recovery");
  expect(localStorage.getItem(key)).toBe("opaque existing encrypted copy");
});
