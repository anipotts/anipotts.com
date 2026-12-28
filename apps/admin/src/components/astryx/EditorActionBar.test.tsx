// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorActionBar, type EditorActionBarProps } from "./EditorActionBar";

const observations: {
  node: Element;
  notify: () => void;
  disconnect: ReturnType<typeof vi.fn>;
}[] = [];

describe("shared editor action bar", () => {
  let host: HTMLElement;
  let root: Root;
  let compact: boolean;
  let shows: ReturnType<typeof vi.fn>;
  let mounted: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    compact = false;
    observations.length = 0;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((media: string) => ({
        matches: media.includes("max-width") ? compact : false,
        media,
        addEventListener() {},
        removeEventListener() {},
      })),
    );
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private callback: () => void;
        disconnect = vi.fn();
        constructor(callback: () => void) {
          this.callback = callback;
        }
        observe(node: Element) {
          observations.push({
            node,
            notify: this.callback,
            disconnect: this.disconnect,
          });
        }
        unobserve() {}
      },
    );
    shows = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "showPopover", {
      configurable: true,
      value: shows,
    });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", {
      configurable: true,
      value: vi.fn(),
    });
    host = document.createElement("section");
    host.className = "editor-workspace";
    document.body.append(host);
    root = createRoot(host);
    mounted = true;
  });

  afterEach(() => {
    if (mounted) act(() => root.unmount());
    host.remove();
    delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover;
    delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function render(props: Partial<EditorActionBarProps> = {}) {
    act(() =>
      root.render(
        <EditorActionBar
          back={{ href: "/content?group=writing", label: "Back to Writing" }}
          title="A deliberately long article title with enough context to identify the record"
          status="draft"
          {...props}
        />,
      ),
    );
  }

  it.each([false, true])(
    "names the record and its status at compact=%s",
    (isCompact) => {
      compact = isCompact;
      render({ preview: { isPressed: false, onChange: vi.fn() } });
      expect(host.querySelector("h1")?.textContent).toBe(
        "A deliberately long article title with enough context to identify the record",
      );
      expect(host.querySelector("[data-fit]")).toBeNull();
      expect(host.querySelector(".editor-save-status")?.textContent).toBe(
        "Draft",
      );
    },
  );

  it("puts every action but Publish in one sheet on a phone", () => {
    compact = true;
    const history = vi.fn();
    const preview = vi.fn();
    render({
      properties: { onClick: vi.fn() },
      history: { onClick: history },
      preview: { isPressed: false, onChange: preview },
      publish: { label: "Publish", onClick: vi.fn() },
      menu: [[], [{ label: "Download a copy", onClick: vi.fn() }]],
    });
    const sheet = document.querySelector('dialog[aria-label="More actions"]')!;
    expect(
      [...sheet.querySelectorAll(".editor-action-sheet-item")].map(
        (item) => item.textContent,
      ),
    ).toEqual(["Preview", "Properties", "History", "Download a copy"]);
    const item = (label: string) =>
      [...sheet.querySelectorAll("button")].find(
        (button) => button.textContent === label,
      )!;
    act(() => item("History").click());
    act(() => item("Preview").click());
    expect(history).toHaveBeenCalledOnce();
    expect(preview).toHaveBeenCalledWith(true);
  });

  it("returns phone sheet focus to its trigger when a pointer click did not focus it", () => {
    compact = true;
    const dialogPrototype = HTMLDialogElement.prototype;
    const previousShow = Object.getOwnPropertyDescriptor(
      dialogPrototype,
      "showModal",
    );
    const previousClose = Object.getOwnPropertyDescriptor(
      dialogPrototype,
      "close",
    );
    Object.defineProperty(dialogPrototype, "showModal", {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    });
    Object.defineProperty(dialogPrototype, "close", {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    try {
      render({ menu: [[{ label: "Download", onClick: vi.fn() }]] });
      const trigger = host.querySelector<HTMLButtonElement>(
        'button[aria-label="More actions"]',
      )!;
      main.focus();
      expect(document.activeElement).toBe(main);
      // HTMLElement.click mirrors a WebKit pointer activation without moving focus.
      act(() => trigger.click());
      const dialog = document.querySelector<HTMLDialogElement>(
        'dialog[aria-label="More actions"]',
      )!;
      expect(dialog.open).toBe(true);
      act(() =>
        dialog.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
      );
      act(() => vi.runAllTimers());
      expect(dialog.open).toBe(false);
      expect(document.activeElement).toBe(trigger);
    } finally {
      scrollTo.mockRestore();
      main.remove();
      if (previousShow)
        Object.defineProperty(dialogPrototype, "showModal", previousShow);
      else Reflect.deleteProperty(dialogPrototype, "showModal");
      if (previousClose)
        Object.defineProperty(dialogPrototype, "close", previousClose);
      else Reflect.deleteProperty(dialogPrototype, "close");
    }
  });

  it("has no menu button without anything to put in it", () => {
    render({ menu: [[]] });
    expect(host.querySelector('button[aria-label="More actions"]')).toBeNull();
    compact = true;
    render({ menu: [[]] });
    expect(host.querySelector('button[aria-label="More actions"]')).toBeNull();
  });

  it("goes back to editing in place from another view", () => {
    const edit = vi.fn();
    render({
      isTitleHidden: true,
      view: { label: "Preview", backLabel: "Back to editing", onBack: edit },
    });
    // The title field is out of view there, so the header's title shows.
    expect(host.querySelector("[data-quiet]")).toBeNull();
    act(() =>
      host
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Back to editing"]',
        )!
        .click(),
    );
    expect(edit).toHaveBeenCalledOnce();
  });

  it("keeps its title back until the page's own has scrolled away", () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const field = document.createElement("div");
    field.className = "document-title";
    host.className = "";
    const page = document.createElement("div");
    page.className = "editor-workspace";
    document.body.append(page);
    page.append(host, field);
    render({ isTitleHidden: true });
    const quiet = () => host.querySelector("[data-quiet]") !== null;
    expect(quiet()).toBe(true);
    expect(host.querySelector("h1")?.textContent).toContain("A deliberately");
    act(() => seen([{ isIntersecting: false }]));
    expect(quiet()).toBe(false);
    act(() => seen([{ isIntersecting: true }]));
    expect(quiet()).toBe(true);
    document.body.append(host);
    page.remove();
  });

  it("exposes Properties and History without opening overflow and keeps their state", () => {
    const properties = vi.fn();
    const history = vi.fn();
    render({
      properties: { onClick: properties, isPressed: true },
      history: { onClick: history },
    });
    const propertiesButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Properties"]',
    )!;
    const historyButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="History"]',
    )!;
    expect(propertiesButton.getAttribute("aria-pressed")).toBe("true");
    act(() => {
      propertiesButton.click();
      historyButton.click();
    });
    expect(properties).toHaveBeenCalledOnce();
    expect(history).toHaveBeenCalledOnce();
    expect(host.querySelector('button[aria-label="More actions"]')).toBeNull();
  });

  it("respects disabled direct actions", () => {
    const properties = vi.fn();
    render({ properties: { onClick: properties, isDisabled: true } });
    act(() =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Properties"]')!
        .click(),
    );
    expect(properties).not.toHaveBeenCalled();
  });

  it("requires 300ms hover intent and cancels a tooltip when the pointer leaves early", () => {
    render({ history: { onClick: vi.fn() } });
    const button = host.querySelector<HTMLButtonElement>(
      'button[aria-label="History"]',
    )!;
    act(() => button.dispatchEvent(new MouseEvent("mouseenter")));
    act(() => vi.advanceTimersByTime(299));
    expect(shows).not.toHaveBeenCalled();
    act(() => button.dispatchEvent(new MouseEvent("mouseleave")));
    act(() => vi.advanceTimersByTime(1));
    expect(shows).not.toHaveBeenCalled();
    act(() => button.dispatchEvent(new MouseEvent("mouseenter")));
    act(() => vi.advanceTimersByTime(300));
    expect(shows).toHaveBeenCalledOnce();
  });

  it("tells the text tools how tall it is, and stops when it leaves", () => {
    render();
    const bar = host.querySelector<HTMLElement>(".editor-bar")!;
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue({
      height: 104,
    } as DOMRect);
    const observer = observations.find(({ node }) => node === bar)!;
    observer.notify();
    expect(host.style.getPropertyValue("--editor-bar-height")).toBe("104px");
    act(() => root.unmount());
    mounted = false;
    expect(observer.disconnect).toHaveBeenCalledOnce();
    expect(host.style.getPropertyValue("--editor-bar-height")).toBe("");
  });

  it.each([false, true])(
    "retains secondary overflow on compact=%s",
    (isCompact) => {
      compact = isCompact;
      render({ menu: [[{ label: "Download", onClick: vi.fn() }]] });
      expect(
        host
          .querySelector('button[aria-label="More actions"]')
          ?.getAttribute("aria-haspopup"),
      ).toBe(isCompact ? "dialog" : "menu");
    },
  );
});
