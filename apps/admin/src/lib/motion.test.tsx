// @vitest-environment jsdom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { joinView, moveTheme, moveView, pageTop } from "./motion";

type Start = Document["startViewTransition"];
let frames: (() => void)[];
let reduced: boolean;
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  frames = [];
  reduced = false;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  document.startViewTransition = ((apply: () => void) => {
    let finish = () => {};
    const finished = new Promise<void>((resolve) => (finish = resolve));
    frames.push(() => {
      apply();
      finish();
    });
    return {
      ready: Promise.reject(new Error("skipped")),
      finished,
      skipTransition() {},
    };
  }) as unknown as Start;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "startViewTransition");
});

function Panel() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => moveView(() => setOpen(!open))}>toggle</button>
      <div className="admin-split-grid" data-panel-open={open} />
      {open && <p>panel</p>}
    </>
  );
}

it("draws the change inside the transition and names a panel's move", async () => {
  act(() => root.render(<Panel />));
  act(() => host.querySelector("button")!.click());
  expect(host.querySelector("p")).toBeNull();
  // Drawn before the callback returns, which is when the browser looks.
  act(() => {
    frames[0]!();
    expect(host.querySelector("p")).not.toBeNull();
    expect(document.documentElement.dataset.motion).toBe("same panel");
  });
  await act(async () => {});
  expect(document.documentElement.dataset.motion).toBeUndefined();
});

it("keeps changes in order when a second one arrives before the frame", () => {
  const seen: string[] = [];
  moveView(() => seen.push("open"));
  reduced = true;
  moveView(() => seen.push("close"));
  frames.forEach((frame) => frame());
  expect(seen).toEqual(["open", "close"]);
});

it("changes at once for reduced motion, a swipe back and older browsers", () => {
  const update = vi.fn();
  moveView(update, {
    event: { hasUAVisualTransition: true } as PopStateEvent,
  });
  reduced = true;
  moveView(update);
  Reflect.deleteProperty(document, "startViewTransition");
  moveView(update);
  expect(update).toHaveBeenCalledTimes(3);
  expect(frames).toHaveLength(0);
});

it("carries a joined change in the next move, or moves it alone", () => {
  const order: string[] = [];
  const finish = joinView(() => order.push("close"));
  moveView(() => order.push("page"));
  finish();
  expect(frames).toHaveLength(1);
  frames[0]!();
  expect(order).toEqual(["close", "page"]);
  joinView(() => order.push("alone"))();
  expect(frames).toHaveLength(2);
  frames[1]!();
  expect(order).toEqual(["close", "page", "alone"]);
});
it("starts a page drawn in place at the top of whichever scroller holds it", () => {
  host.id = "astryx-app-shell-main";
  host.scrollTo = vi.fn() as unknown as typeof host.scrollTo;
  const page = document.createElement("div");
  page.scrollTop = 40;
  Object.defineProperty(document, "scrollingElement", {
    configurable: true,
    value: page,
  });
  pageTop();
  expect(host.scrollTo).toHaveBeenCalledWith(0, 0);
  expect(page.scrollTop).toBe(0);
  Reflect.deleteProperty(document, "scrollingElement");
});

it("lands on the last theme when a second choice cuts off the first", () => {
  Element.prototype.animate = (() => ({ cancel() {} })) as never;
  const seen: string[] = [];
  const turn = (from: "light" | "dark", to: "light" | "dark") =>
    moveTheme(() => seen.push(to), { from, to });
  turn("light", "dark");
  expect(seen).toEqual([]);
  turn("dark", "light");
  // The first change is applied before the second one starts.
  expect(seen).toEqual(["dark"]);
  act(() => frames.forEach((frame) => frame()));
  expect(seen).toEqual(["dark", "light"]);
  Reflect.deleteProperty(Element.prototype, "animate");
});

it("changes the theme at once with reduced motion, and when nothing would look different", () => {
  const change = vi.fn();
  moveTheme(change, { from: "dark", to: "dark" });
  expect(change).toHaveBeenCalledTimes(1);
  reduced = true;
  moveTheme(change, { from: "dark", to: "light" });
  expect(change).toHaveBeenCalledTimes(2);
  expect(frames).toHaveLength(0);
});
