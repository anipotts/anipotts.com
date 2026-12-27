// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { StickyBar } from "./sticky";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.unstubAllGlobals());

it("gives the page its height while it holds, and only then", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly measure: () => void) {}
      observe() {
        this.measure();
      }
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = (isSticky: boolean) =>
    act(async () =>
      root.render(
        <div className="workspace-page">
          <StickyBar isSticky={isSticky}>
            <input aria-label="Search" />
          </StickyBar>
        </div>,
      ),
    );
  const height = () =>
    host
      .querySelector<HTMLElement>(".workspace-page")!
      .style.getPropertyValue("--workspace-bar-height");
  await show(true);
  expect(height()).toBe("0px");
  // The field stays the same one, so typing carries on across pages.
  const field = host.querySelector("input");
  await show(false);
  expect(height()).toBe("");
  expect(host.querySelector("input")).toBe(field);
  await act(async () => root.unmount());
});
