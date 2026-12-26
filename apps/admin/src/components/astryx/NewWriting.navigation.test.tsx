// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import "./NewWriting";
let NewWriting: typeof import("./NewWriting").NewWriting;
let Provider: typeof import("../workspace/AdminUI").AdminUIProvider;
let navigation: typeof import("../../lib/editorial-navigation");
let host: HTMLDivElement, root: Root;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
beforeEach(async () => {
  vi.resetModules();
  ({ NewWriting } = await import("./NewWriting"));
  ({ AdminUIProvider: Provider } = await import("../workspace/AdminUI"));
  navigation = await import("../../lib/editorial-navigation");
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
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function mount(kind: "writing" | "work" = "writing") {
  await act(async () => {
    root.render(
      <Provider enabled mode="light">
        <NewWriting
          recordKind={kind}
          back={{
            href: `/content/${kind === "work" ? "projects" : "writing"}`,
            label: "Back to library",
          }}
        />
      </Provider>,
    );
  });
}
async function title(value: string) {
  await act(async () => {
    const field = host.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function address(value: string) {
  await act(async () => {
    host
      .querySelector<HTMLButtonElement>('button[aria-label="Edit address"]')!
      .click();
  });
  await act(async () => {
    const field = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
function back() {
  const link = host.querySelector<HTMLAnchorElement>(
    'a[aria-label="Back to library"]',
  )!;
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  link.dispatchEvent(event);
  return event.defaultPrevented;
}
it("marks input unsafe inside the input event, before React renders", async () => {
  await mount();
  let warnedInEvent = false;
  const listener = () => {
    warnedInEvent = unload();
  };
  document.addEventListener("input", listener);
  try {
    await title("Immediate unload");
  } finally {
    document.removeEventListener("input", listener);
  }
  expect(warnedInEvent).toBe(true);
  expect(unload()).toBe(true);
});

it.each(["writing", "work"] as const)(
  "%s Back asks before abandoning a typed title",
  async (kind) => {
    await mount(kind);
    await title("Keep this title");
    const commit = vi
      .spyOn(navigation, "commitAdminNavigation")
      .mockImplementation(() => {});
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false);
    await act(async () => {
      expect(back()).toBe(true);
    });
    expect(confirm).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
    expect(host.querySelector("textarea")!.value).toBe("Keep this title");
    confirm.mockReturnValueOnce(true);
    await act(async () => {
      back();
    });
    expect(commit).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  },
);
it("a blank form can be left when browser storage is full", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("synthetic storage refusal");
  });
  await mount();
  expect(unload()).toBe(false);
  const commit = vi
    .spyOn(navigation, "commitAdminNavigation")
    .mockImplementation(() => {});
  await act(async () => navigation.navigateAdmin("/content/writing"));
  expect(commit).toHaveBeenCalledOnce();
});

it.each(["writing", "work"] as const)(
  "retains new %s fields for download on expiry, clearing on logout",
  async (recordKind) => {
    await act(async () =>
      root.render(
        <Provider enabled mode="light">
          <NewWriting recordKind={recordKind} />
        </Provider>,
      ),
    );
    await title("My unfinished title");
    await address("custom-address");
    const { lockProtectedSession } =
      await import("../../lib/protected-admin-json");
    await act(async () => lockProtectedSession("expired"));
    expect(host.textContent).toContain("Title: My unfinished title");
    expect(host.textContent).toContain("Address: custom-address");
    expect(host.textContent).toContain("Download current draft");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await act(async () => lockProtectedSession("logout"));
    expect(host.textContent).not.toContain("My unfinished title");
    expect(host.textContent).not.toContain("custom-address");
    expect(host.textContent).not.toContain("Download current draft");
    const signedOutUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(signedOutUnload);
    expect(signedOutUnload.defaultPrevented).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  },
);
