// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Editor } from "@tiptap/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ArticleBody } from "./ArticleBody";
import type { EditorialImages } from "../../lib/editorial-images";
import { editorialMediaPrefix } from "../../lib/editorial-media";
let editor: Editor | null;
vi.mock("@tiptap/react", async (original) => {
  const actual = await original<typeof import("@tiptap/react")>();
  return {
    ...actual,
    useEditor: (...args: Parameters<typeof actual.useEditor>) => {
      editor = actual.useEditor(...args);
      return editor;
    },
  };
});
type ShownToast = { body: string; endContent?: any };
const toasts = vi.hoisted(() => [] as ShownToast[]);
vi.mock("@astryxdesign/core/Toast", () => ({
  useToast: () => (toast: ShownToast) => {
    toasts.push(toast);
    return () => {};
  },
}));
const upload = vi.fn<EditorialImages["upload"]>();
const images: EditorialImages = { upload, load: vi.fn() };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;
const mount = (value: string) =>
  act(async () =>
    root.render(
      <ArticleBody images={images} value={value} onChange={() => {}} />,
    ),
  );
const labels = () =>
  Array.from(document.querySelectorAll<HTMLElement>("button")).map(
    (node) => node.getAttribute("aria-label") ?? node.textContent?.trim(),
  );
/** Each image in the text, as [address, description]. */
function photos() {
  const found: [string, string][] = [];
  editor!.state.doc.descendants((node) => {
    if (node.type.name === "image")
      found.push([String(node.attrs.src), String(node.attrs.alt)]);
  });
  return found;
}
/** Puts the writer on one photo, as a tap does. */
const select = (alt: string) =>
  act(async () => {
    editor!.state.doc.descendants((node, pos) => {
      if (node.type.name === "image" && node.attrs.alt === alt)
        editor!.commands.setNodeSelection(pos);
    });
    editor!.view.dom.dispatchEvent(
      new FocusEvent("focusin", { bubbles: true }),
    );
  });
const photo = (name = "b.png") => new File(["B"], name, { type: "image/png" });
async function pick(file: File) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(
    async () =>
      void input.dispatchEvent(new Event("change", { bubbles: true })),
  );
}
const field = () =>
  document.querySelector<HTMLInputElement>(".editor-link-overlay input")!;
async function fill(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function click(label: string) {
  const button = Array.from(
    document.querySelectorAll<HTMLElement>("button, [role=menuitem]"),
  ).find(
    (node) =>
      node.textContent?.trim() === label ||
      node.getAttribute("aria-label") === label,
  );
  expect(button, label).toBeTruthy();
  act(() => button!.click());
}
beforeEach(() => {
  toasts.length = 0;
  upload.mockReset();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ close() {} })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("React", React);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    })),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("offers photo tools in the same toolbar while one is selected, and no crop for GIFs", async () => {
  await mount(
    `![Animated](${editorialMediaPrefix}a.gif)\n\n![Still](${editorialMediaPrefix}b.png)\n\n![Elsewhere](https://example.com/c.png)`,
  );
  expect(labels()).toContain("Bold");
  await select("Animated");
  expect(labels()).toEqual(["Describe", "Replace", "Remove"]);
  await select("Still");
  expect(labels()).toEqual(["Describe", "Replace", "Crop", "Remove"]);
  // Only the site's own photos can be read back to be cropped.
  await select("Elsewhere");
  expect(labels()).not.toContain("Crop");
  click("Remove");
  expect(photos()).toHaveLength(2);
});

it("puts a picked photo at the cursor, asks what it shows, and goes on below it", async () => {
  upload.mockResolvedValue("/images/new.png");
  await mount("Before\n\nAfter");
  act(() => editor!.commands.setTextSelection(7));
  await pick(photo());
  expect(photos()).toEqual([["/images/new.png", ""]]);
  expect(document.body.textContent).toContain("What does this photo show?");
  await fill("A quiet street");
  click("Done");
  expect(photos()).toEqual([["/images/new.png", "A quiet street"]]);
  expect(document.body.textContent).not.toContain("What does this photo show?");
  act(() => editor!.commands.insertContent("Next"));
  expect(editor!.getMarkdown()).toMatch(
    /Before\s+!\[A quiet street\]\(\/images\/new\.png\)\s+NextAfter|Before\s+!\[A quiet street\]\(\/images\/new\.png\)\s+Next\s+After/u,
  );
});

it("describes the photo the panel opened on after the cursor moves", async () => {
  await mount(
    "![Opened](https://example.com/a.png)\n\n![Other](https://example.com/b.png)",
  );
  await select("Opened");
  click("Describe");
  expect(field().value).toBe("Opened");
  await select("Other");
  await fill("Updated");
  click("Done");
  expect(photos()).toEqual([
    ["https://example.com/a.png", "Updated"],
    ["https://example.com/b.png", "Other"],
  ]);
});

it("replaces a photo in place and keeps its description", async () => {
  upload.mockResolvedValue("/images/new.png");
  await mount("![Mine](https://example.com/a.png)");
  await select("Mine");
  await pick(photo());
  expect(photos()).toEqual([["/images/new.png", "Mine"]]);
});

/** The editor's paste handler gained a fourth argument, whether to paste as
 * plain text. This call fits the types from before and after. */
const paste = (event: Event) =>
  (
    editor!.options.editorProps.handlePaste as
      ((...args: unknown[]) => unknown) | undefined
  )?.(editor!.view, event, null, false);

it.each(["paste", "drop"])(
  "a failed %s changes nothing and can be tried again",
  async (kind) => {
    upload.mockRejectedValueOnce(new Error("offline"));
    upload.mockResolvedValueOnce("/images/new.png");
    await mount("![Previous](https://example.com/a.png)\n\nText");
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(
      event,
      kind === "paste" ? "clipboardData" : "dataTransfer",
      { value: { files: [photo()] } },
    );
    if (kind === "drop")
      vi.spyOn(editor!.view, "posAtCoords").mockReturnValue(null);
    act(() =>
      editor!.commands.setTextSelection(editor!.state.doc.content.size - 1),
    );
    await act(async () => {
      if (kind === "paste") paste(event);
      else
        editor!.options.editorProps.handleDrop?.(
          editor!.view,
          event as DragEvent,
          null!,
          false,
        );
    });
    expect(photos()).toEqual([["https://example.com/a.png", "Previous"]]);
    expect(toasts.at(-1)!.body).toBe("Couldn’t save the photo.");
    await act(async () => toasts.at(-1)!.endContent.props.onClick());
    expect(photos()).toEqual([
      ["https://example.com/a.png", "Previous"],
      ["/images/new.png", ""],
    ]);
  },
);

it("tries a failed photo again where it was meant to go, after more writing", async () => {
  upload.mockRejectedValueOnce(new Error("offline"));
  upload.mockResolvedValue("/images/new.png");
  await mount("One\n\nTwo");
  act(() => void editor!.commands.setTextSelection(4));
  await pick(photo());
  act(() => void editor!.commands.insertContentAt(1, "Before "));
  await act(async () => toasts.at(-1)!.endContent.props.onClick());
  expect(editor!.state.doc.child(1).type.name).toBe("image");
  expect(editor!.state.doc.child(2).textContent).toBe("Two");
});

it("does not try again over another photo once the replaced one is gone", async () => {
  upload.mockRejectedValueOnce(new Error("offline"));
  await mount("![Old](/images/old.png)\n\n![Other](/images/other.png)");
  await select("Old");
  await pick(photo());
  const retry = toasts.at(-1)!.endContent;
  act(() => void editor!.commands.deleteSelection());
  await select("Other");
  await act(async () => retry.props.onClick());
  expect(upload).toHaveBeenCalledOnce();
  expect(photos()).toEqual([["/images/other.png", "Other"]]);
  expect(toasts.at(-1)!.body).toContain("place was deleted");
  expect(toasts.at(-1)!.endContent).toBeFalsy();
});

it("says so when a photo can’t be opened", async () => {
  vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error("decode"));
  await mount("Text");
  await pick(photo("a.heic"));
  expect(toasts.at(-1)!.body).toBe(
    "This photo couldn’t be opened. Try a JPEG, PNG, WebP or GIF.",
  );
  expect(upload).not.toHaveBeenCalled();
});

it("drops a photo whose upload ends after the editor closed", async () => {
  let finish!: (src: string) => void;
  upload.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  await mount("Text");
  await pick(photo());
  const signal = upload.mock.calls[0]![1];
  act(() => root.unmount());
  expect(signal.aborted).toBe(true);
  await act(async () => finish("/images/new.png"));
  expect(toasts).toEqual([]);
  root = createRoot(host);
});

it("turns pasted Markdown into formatting", async () => {
  await mount("");
  const event = new Event("paste", { cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      files: [],
      getData: (type: string) =>
        type === "text/plain" ? "## Title\n\n- one\n- two" : "",
    },
  });
  act(() => {
    paste(event);
  });
  expect(editor!.view.dom.querySelector("h2")?.textContent).toBe("Title");
  expect(editor!.view.dom.querySelectorAll("li")).toHaveLength(2);
});

it("links the selected words, adding https:// itself", async () => {
  await mount("Read this");
  vi.spyOn(editor!.view, "coordsAtPos").mockReturnValue({
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  });
  act(() => editor!.commands.setTextSelection({ from: 6, to: 10 }));
  click("Link");
  await fill("not a link");
  click("Done");
  expect(document.body.textContent).toContain(
    "That address doesn’t look right.",
  );
  await fill("example.com/a");
  click("Done");
  expect(editor!.getMarkdown()).toBe("Read [this](https://example.com/a)");
});

it("inserts a GIF after the paragraph when the caret is inside a word", async () => {
  upload.mockResolvedValue("/images/demo.gif");
  await mount("Still writing.\n\nNext");
  act(() => editor!.commands.setTextSelection(4));
  await pick(new File(["GIF89a"], "demo.gif", { type: "image/gif" }));
  expect(editor!.state.doc.child(0).textContent).toBe("Still writing.");
  expect(editor!.state.doc.child(1).attrs.src).toBe("/images/demo.gif");
  expect(editor!.state.doc.child(2).textContent).toBe("Next");
});
