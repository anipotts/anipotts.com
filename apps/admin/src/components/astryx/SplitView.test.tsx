// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PANEL_MIN_WIDTH,
  SplitPanel,
  SplitView,
  useSplitView,
} from "./SplitView";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
// jsdom serves modules over http, so the stylesheet is read from the package.
const shell = readFileSync(
  join(process.cwd(), "src/styles/shell.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");
const flat = shell.replace(/\s+/g, " ");

/** The declarations of the first rule whose prelude ends with `selector`,
 * inside `within` when given. */
function rule(selector: string, within = ""): string {
  const start = flat.indexOf(within);
  const at = flat.indexOf(`${selector} {`, start);
  expect(at, `${within} ${selector}`).toBeGreaterThan(-1);
  return flat.slice(at, flat.indexOf("}", at));
}

describe("SplitView", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the list alone until an item opens beside it", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<SplitView list={<p>List</p>} />);
    const grid = host.querySelector(".admin-split > .admin-split-grid")!;
    expect(grid.getAttribute("data-panel-open")).toBe("false");
    expect(grid.querySelector(".admin-split-panel")).toBeNull();
    host.innerHTML = renderToStaticMarkup(
      <SplitView
        list={<p>List</p>}
        listClassName="workspace-list"
        panel={
          <SplitPanel header={<h2>Record</h2>} aria-label="Record">
            <p>Body</p>
          </SplitPanel>
        }
      />,
    );
    const open = host.querySelector(".admin-split-grid")!;
    expect(open.getAttribute("data-panel-open")).toBe("true");
    expect(
      [...open.children].map((child) => child.className.split(" ")),
    ).toEqual([["admin-split-list", "workspace-list"], ["admin-split-panel"]]);
    const panel = open.querySelector('section[aria-label="Record"]')!;
    expect([...panel.children].map((child) => child.className)).toEqual([
      "admin-split-panel-header",
      "admin-split-panel-body",
    ]);
  });

  it("tells the panel whether it sits beside the list", () => {
    let width = PANEL_MIN_WIDTH;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: width >= Number(/min-width: (\d+)px/.exec(query)![1]),
      addEventListener() {},
      removeEventListener() {},
    }));
    const seen: boolean[] = [];
    function Probe() {
      seen.push(useSplitView());
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<SplitView list={<Probe />} />));
    expect(seen.at(-1)).toBe(true);
    width = PANEL_MIN_WIDTH - 1;
    act(() => root.render(<SplitView key="narrow" list={<Probe />} />));
    expect(seen.at(-1)).toBe(false);
    act(() => root.unmount());
  });

  it("mirrors the sidebar beside the page, and is the page when narrower", () => {
    const wide = `@media (min-width: ${PANEL_MIN_WIDTH}px)`;
    expect(flat).toContain(wide);
    // One panel for every screen, the editor's inspector included.
    const panel = rule(".admin-split-panel, .record-inspector:not(#\\#)", wide);
    expect(panel).toContain("position: fixed");
    expect(panel).toContain("inset-block: 0");
    expect(panel).toContain("inline-size: var(--admin-panel-size)");
    expect(panel).toContain("background: var(--color-workspace-sidebar");
    expect(panel).toContain("overflow-y: auto");
    expect(panel).toContain("overscroll-behavior: contain");
    const header = rule(".admin-split-panel-header", wide);
    expect(header).toContain("position: sticky");
    expect(header).toContain("inset-block-start: 0");
    // Main makes exactly the panel's room.
    expect(flat).toContain("margin-inline-end: var(--admin-panel-size)");
    // Narrower, the open panel is the page and the list steps aside.
    expect(
      flat.slice(flat.indexOf(`@media (max-width: ${PANEL_MIN_WIDTH - 1}px)`)),
    ).toMatch(
      /^@media [^{]+\{ \.workspace-page:has\(\.admin-split-grid\[data-panel-open="true"\]\) \.workspace-page-header, \.admin-split-grid\[data-panel-open="true"\] > \.admin-split-list, \.admin-split-beside-only \{ display: none; \}/,
    );
  });

  describe("moving through the list", () => {
    const names = ["One", "Two", "Three"];
    function Harness({ start }: { start: number }) {
      const [open, setOpen] = useState<number | null>(start);
      return (
        <SplitView
          list={
            <>
              <input aria-label="Filter" />
              {names.map((name, index) => (
                <button
                  key={name}
                  type="button"
                  data-row-link=""
                  aria-current={open === index ? "true" : undefined}
                  onClick={() => setOpen(index)}
                >
                  {name}
                </button>
              ))}
            </>
          }
          panel={
            open !== null && (
              <SplitPanel
                tabIndex={-1}
                header={<h2>{names[open]}</h2>}
                onClose={() => setOpen(null)}
              >
                <p id="body" tabIndex={0}>
                  Body
                </p>
              </SplitPanel>
            )
          }
        />
      );
    }
    function mount(start: number) {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      act(() => root.render(<Harness start={start} />));
      return {
        host,
        title: () => host.querySelector("h2")?.textContent,
        place: () =>
          host.querySelector(".admin-split-panel-place")?.textContent,
        button: (label: string) =>
          host.querySelector<HTMLButtonElement>(
            `.admin-split-panel-bar button[aria-label="${label}"]`,
          )!,
        press: (selector: string, key: string) =>
          act(() => {
            host.querySelector(selector)!.dispatchEvent(
              new KeyboardEvent("keydown", {
                key,
                bubbles: true,
                cancelable: true,
              }),
            );
          }),
        end: () => {
          act(() => root.unmount());
          host.remove();
        },
      };
    }

    it("says where the open row sits and steps to the one before or after", () => {
      const view = mount(0);
      expect(view.place()).toBe("1 of 3");
      const disabled = (label: string) => {
        const button = view.button(label);
        return (
          button.disabled || button.getAttribute("aria-disabled") === "true"
        );
      };
      expect(disabled("Previous")).toBe(true);
      act(() => view.button("Next").click());
      expect(view.title()).toBe("Two");
      expect(view.place()).toBe("2 of 3");
      act(() => view.button("Next").click());
      expect(disabled("Next")).toBe(true);
      act(() => view.button("Close").click());
      expect(view.title()).toBeUndefined();
      view.end();
    });

    it("counts an item listed twice once", () => {
      function Twice() {
        const [open, setOpen] = useState("a");
        return (
          <SplitView
            list={["a", "b", "b", "a", "c"].map((id, index) => (
              <a
                key={index}
                href={`#${id}`}
                data-row-link=""
                aria-current={open === id ? "true" : undefined}
                onClick={() => setOpen(id)}
              >
                {id}
              </a>
            ))}
            panel={
              <SplitPanel header={<h2>{open}</h2>} onClose={() => {}}>
                Body
              </SplitPanel>
            }
          />
        );
      }
      const host = document.body.appendChild(document.createElement("div"));
      const root = createRoot(host);
      act(() => root.render(<Twice />));
      const seen = [];
      for (let i = 0; i < 3; i++) {
        seen.push(
          `${host.querySelector("h2")!.textContent} ${host.querySelector(".admin-split-panel-place")!.textContent}`,
        );
        act(() =>
          host
            .querySelector<HTMLElement>(
              '.admin-split-panel-bar button[aria-label="Next"]',
            )!
            .click(),
        );
      }
      expect(seen).toEqual(["a 1 of 3", "b 2 of 3", "c 3 of 3"]);
      act(() => root.unmount());
      host.remove();
    });

    it("counts again when the list folds rows on its own", async () => {
      let fold = () => {};
      function Group() {
        const [folded, setFolded] = useState(false);
        fold = () => setFolded(true);
        return folded ? null : (
          <a href="#first" data-row-link="">
            First
          </a>
        );
      }
      const host = document.body.appendChild(document.createElement("div"));
      const root = createRoot(host);
      act(() =>
        root.render(
          <SplitView
            list={
              <>
                <Group />
                <a href="#open" data-row-link="" aria-current="true">
                  Open
                </a>
                <a href="#last" data-row-link="">
                  Last
                </a>
              </>
            }
            panel={
              <SplitPanel header={<h2>Open</h2>} onClose={() => {}}>
                Body
              </SplitPanel>
            }
          />,
        ),
      );
      const place = () =>
        host.querySelector(".admin-split-panel-place")!.textContent;
      expect(place()).toBe("2 of 3");
      await act(async () => fold());
      expect(place()).toBe("1 of 2");
      act(() => root.unmount());
      host.remove();
    });

    it("steps with the arrows, except where they already mean something", () => {
      const view = mount(1);
      view.press(".admin-split-panel", "ArrowDown");
      expect(view.title()).toBe("Three");
      view.press(".admin-split-panel", "ArrowDown");
      expect(view.title()).toBe("Three");
      view.press("[data-row-link]", "ArrowUp");
      expect(view.title()).toBe("Two");
      // A field keeps its arrows, and reading the body keeps scrolling.
      view.press("input", "ArrowUp");
      view.press("#body", "ArrowUp");
      expect(view.title()).toBe("Two");
      view.end();
    });
  });
});
