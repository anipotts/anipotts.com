// @vitest-environment jsdom
import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Editor } from "@tiptap/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ArticleBody } from "./ArticleBody";
import { editorialImages } from "../../lib/editorial-images";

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
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;
const changed = vi.fn();
const dirty = vi.fn();
const flushRef = createRef<(() => void) | null>();

async function render(
  value = "Original article",
  resetGeneration = 0,
  disabled = false,
) {
  await act(async () =>
    root.render(
      <ArticleBody
        images={editorialImages}
        value={value}
        onChange={changed}
        onDirty={dirty}
        flushRef={flushRef}
        resetGeneration={resetGeneration}
        disabled={disabled}
      />,
    ),
  );
}
function control(label: string): HTMLButtonElement {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>("button, [role=menuitem]"),
  ).find(
    (item) =>
      item.getAttribute("aria-label") === label ||
      item.textContent?.trim() === label,
  );
  expect(button, label).toBeTruthy();
  return button!;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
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

it("always exposes the same toolbar across cursor and selection changes without a second floating toolbar", async () => {
  await render();
  const toolbar = host.querySelector(
    '[role="toolbar"][aria-label="Article formatting"]',
  );
  expect(toolbar).not.toBeNull();
  expect(host.textContent).not.toContain("Format and insert");
  const controls = Array.from(toolbar!.querySelectorAll("button"));
  act(() => editor!.commands.setTextSelection({ from: 1, to: 9 }));
  expect(
    host.querySelector('[role="toolbar"][aria-label="Article formatting"]'),
  ).toBe(toolbar);
  expect(Array.from(toolbar!.querySelectorAll("button"))).toEqual(controls);
  expect(
    host.querySelector('[aria-label="Selected text formatting"]'),
  ).toBeNull();
  act(() => editor!.commands.setTextSelection(9));
  expect(Array.from(toolbar!.querySelectorAll("button"))).toEqual(controls);
  expect(changed).not.toHaveBeenCalled();
});

it("applies formatting from keyboard-focused controls to the original selection and keeps undo local until flush", async () => {
  await render();
  act(() => editor!.commands.setTextSelection({ from: 1, to: 9 }));
  act(() => control("Bold").focus());
  expect(document.activeElement).toBe(control("Bold"));
  act(() => control("Bold").click());
  expect(editor!.state.selection.from).toBe(1);
  expect(editor!.state.selection.to).toBe(9);
  expect(editor!.isActive("bold")).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  act(() => flushRef.current?.());
  expect(changed).toHaveBeenLastCalledWith("**Original** article");
  act(() => control("Undo").click());
  act(() => flushRef.current?.());
  expect(changed).toHaveBeenLastCalledWith("Original article");
  act(() => control("Redo").click());
  act(() => flushRef.current?.());
  expect(changed).toHaveBeenLastCalledWith("**Original** article");
});

it("turns a style on with one tap and off with another", async () => {
  await render();
  act(() => control("Heading").click());
  expect(editor!.isActive("heading", { level: 2 })).toBe(true);
  expect(control("Heading").getAttribute("aria-pressed")).toBe("true");
  act(() => control("Subheading").click());
  expect(editor!.isActive("heading", { level: 3 })).toBe(true);
  act(() => control("Subheading").click());
  expect(editor!.isActive("paragraph")).toBe(true);
  act(() => control("Bullet list").click());
  expect(editor!.isActive("bulletList")).toBe(true);
});

it("keeps the cursor and a phone's keyboard when a tool is pressed", async () => {
  await render();
  const press = new MouseEvent("mousedown", {
    bubbles: true,
    cancelable: true,
  });
  control("Heading").dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
});

it("preserves pending typing through parent renders and discards it only for an explicit authoritative reset", async () => {
  await render();
  act(() => editor!.commands.insertContent("Pending "));
  await render();
  expect(editor!.getText()).toContain("Pending ");
  expect(changed).not.toHaveBeenCalled();
  await render("Restored article", 1);
  expect(editor!.getText()).toBe("Restored article");
  act(() => flushRef.current?.());
  expect(changed).not.toHaveBeenCalled();
});

it("does not intercept IME composition as a formatting shortcut", async () => {
  await render();
  for (const key of ["k", "/"]) {
    const event = new KeyboardEvent("keydown", {
      key,
      ctrlKey: key === "k",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    expect(
      editor!.options.editorProps.handleKeyDown?.(editor!.view, event),
    ).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(document.querySelector(".editor-link-overlay")).toBeNull();
});

it("disables formatting with the editor while retaining its stable layout", async () => {
  await render("Original article", 0, true);
  const buttons = Array.from(
    host.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button'),
  );
  expect(buttons.length).toBeGreaterThan(0);
  expect(
    buttons.every(
      (button) =>
        button.disabled || button.getAttribute("aria-disabled") === "true",
    ),
  ).toBe(true);
  act(() => control("Bold").click());
  expect(editor!.isActive("bold")).toBe(false);
  expect(changed).not.toHaveBeenCalled();
  expect(editor!.isEditable).toBe(false);
});

/** Never closed, so the visual editor cannot say where the code ends. */
const unfinished = "```js\nconst value = 1;\n\n\n\n";

it("locks advanced formatting in place while the text around it is written", async () => {
  const block =
    "<details><summary>Details</summary>Keep this exact HTML.</details>";
  await render(`Before\n\n${block}\n\nAfter`);
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.querySelector(".article-locked")?.textContent).toBe(
    `HTML${block}`,
  );
  act(() => editor!.commands.insertContentAt(1, "Written "));
  act(() => flushRef.current?.());
  expect(changed).toHaveBeenLastCalledWith(
    `Written Before\n\n${block}\n\nAfter`,
  );
});

it("edits a locked block as Markdown", async () => {
  await render("Before\n\n<b>Old</b>\n\nAfter");
  let position = 0;
  editor!.state.doc.descendants((node, at) => {
    if (node.type.name === "lockedBlock") position = at;
  });
  act(() => {
    editor!.commands.setNodeSelection(position);
    editor!.view.dom.dispatchEvent(
      new FocusEvent("focusin", { bubbles: true }),
    );
  });
  act(() => control("Edit").click());
  const input = document.querySelector<HTMLTextAreaElement>("textarea")!;
  expect(input.value).toBe("<b>Old</b>");
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(input, "Now plain");
  act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
  act(() => control("Done").click());
  act(() => flushRef.current?.());
  expect(changed).toHaveBeenLastCalledWith("Before\n\nNow plain\n\nAfter");
});

it("falls back to the source when the text cannot be read as blocks", async () => {
  const source = unfinished;
  await render(source);
  expect(host.querySelector('[aria-label="Article formatting"]')).toBeNull();
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    source,
  );
  expect(changed).not.toHaveBeenCalled();
});

it("keeps source edits focused until the author explicitly returns to rich text", async () => {
  function ControlledSource() {
    const [value, setValue] = React.useState(unfinished);
    return (
      <ArticleBody
        images={editorialImages}
        value={value}
        onChange={(next) => {
          changed(next);
          setValue(next);
        }}
      />
    );
  }
  await act(async () => root.render(<ControlledSource />));
  const textarea = host.querySelector<HTMLTextAreaElement>("textarea")!;
  textarea.focus();
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(textarea, "Plain text");
  textarea.setSelectionRange(3, 3);
  act(() => textarea.dispatchEvent(new Event("input", { bubbles: true })));
  expect(host.querySelector("textarea")).toBe(textarea);
  expect(document.activeElement).toBe(textarea);
  expect(textarea.selectionStart).toBe(3);
  expect(changed).toHaveBeenCalledWith("Plain text");
  changed.mockClear();
  act(() => control("Use rich text").click());
  expect(host.querySelector("textarea")).toBeNull();
  expect(editor!.getText()).toBe("Plain text");
  expect(document.activeElement).toBe(editor!.view.dom);
  expect(changed).not.toHaveBeenCalled();
});

it("keeps unsupported source exact and chooses the appropriate mode on restore", async () => {
  const source = unfinished;
  await render(source);
  expect(host.textContent).not.toContain("Use rich text");
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    source,
  );
  await render("Restored article", 1);
  expect(host.querySelector("textarea")).toBeNull();
  expect(editor!.getText()).toBe("Restored article");
  expect(changed).not.toHaveBeenCalled();
});

it("counts visible prose while typing without flushing buffered changes", async () => {
  await render(
    "## A heading\n\nHello **world**.\n\n![Several words of image description](https://example.com/a.png)",
  );
  expect(host.querySelector(".article-word-count")?.textContent).toBe(
    "4 words",
  );
  act(() => editor!.commands.insertContent("Extra "));
  expect(host.querySelector(".article-word-count")?.textContent).toBe(
    "5 words",
  );
  expect(dirty).toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

it("opens an image followed by blank lines without rewriting its source", async () => {
  const source =
    "![weekly usage fills](/images/editorial/" +
    "a".repeat(64) +
    ".gif)\n\n\n\n";
  await render(source);
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.querySelector('img[alt="weekly usage fills"]')).not.toBeNull();
  act(() => flushRef.current?.());
  expect(changed).not.toHaveBeenCalled();
});
