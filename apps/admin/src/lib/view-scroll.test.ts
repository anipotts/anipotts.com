// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { restoreViewScroll } from "./view-scroll";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

it("returns to the place once a page that was too short grows, whichever part grows", () => {
  document.body.innerHTML =
    '<main id="astryx-app-shell-main"><div id="nav"></div><div id="page"></div></main>';
  const main = document.getElementById("astryx-app-shell-main")!;
  // A scroller clamps to its content, which jsdom does not lay out.
  let room = 0;
  let top = 0;
  Object.defineProperty(main, "scrollTop", {
    get: () => top,
    set: (value: number) => (top = Math.min(value, room)),
  });
  const watched = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private grown: () => void) {}
      observe(part: Element) {
        watched.set(part, this.grown);
      }
      disconnect() {
        watched.clear();
      }
    },
  );
  restoreViewScroll({ main: 300, document: 0 });
  expect(top).toBe(0);
  room = 1000;
  watched.get(document.getElementById("page")!)!();
  expect(top).toBe(300);
  expect(watched.size).toBe(0);
});
