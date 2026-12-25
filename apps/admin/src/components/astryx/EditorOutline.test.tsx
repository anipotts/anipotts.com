// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { EditorOutline } from "./EditorOutline";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => vi.unstubAllGlobals());

it("marks the section being edited as the page scrolls", () => {
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    run(0);
    return 0;
  });
  const tops: Record<string, number> = { one: 100, two: 600, three: 1200 };
  const host = document.createElement("div");
  document.body.append(host);
  const sections = Object.keys(tops).map((id) => {
    const node = document.createElement("section");
    node.id = id;
    node.getBoundingClientRect = () => ({ top: tops[id] }) as DOMRect;
    document.body.append(node);
    return node;
  });
  const root = createRoot(host);
  act(() =>
    root.render(
      <EditorOutline
        label="Homepage sections"
        items={Object.keys(tops).map((id) => ({ id, label: id }))}
      />,
    ),
  );
  const current = () =>
    [...host.querySelectorAll('nav[aria-label="Homepage sections"] a')]
      .filter((link) => link.getAttribute("aria-current") === "location")
      .map((link) => link.getAttribute("href"));
  expect(current()).toEqual(["#one"]);
  Object.assign(tops, { one: -900, two: -400, three: 150 });
  act(() => void sections[0]!.dispatchEvent(new Event("scroll")));
  expect(current()).toEqual(["#three"]);
  Object.assign(tops, { one: 200, two: 700, three: 1300 });
  act(() => void sections[0]!.dispatchEvent(new Event("scroll")));
  expect(current()).toEqual(["#one"]);
  act(() => root.unmount());
  host.remove();
  sections.forEach((node) => node.remove());
});
