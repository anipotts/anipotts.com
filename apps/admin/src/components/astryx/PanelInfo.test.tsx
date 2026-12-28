// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InfoList } from "../workspace/Workspace";
import { dialogs } from "./test-panel-info";
import { SplitPanel, SplitView } from "./SplitView";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const page = (details?: React.ReactNode) => (
  <SplitView
    list={<p>List</p>}
    panel={
      <SplitPanel onClose={() => {}} header={<h2>Item</h2>} details={details}>
        <p>Body</p>
      </SplitPanel>
    }
  />
);
const facts = <InfoList groups={[[["Source", "Sample"]]]} />;
const button = (host: Element) =>
  host.querySelector<HTMLButtonElement>('button[aria-label="Details"]');

describe("an open item's Details button", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    dialogs();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("is there only for an item with details, and holds its place while they load", () => {
    const still = (details?: React.ReactNode) => {
      const at = document.createElement("div");
      at.innerHTML = renderToStaticMarkup(page(details));
      return button(at);
    };
    expect(still()).toBeNull();
    expect(still(null)?.disabled || still(null)?.ariaDisabled).toBeTruthy();
    expect(still(facts)?.disabled).toBe(false);
  });

  it("sits last in the bar, before the way out, and opens the list on demand", async () => {
    await act(async () => root.render(page(facts)));
    const labels = [
      ...host.querySelectorAll(".admin-split-panel-end button"),
    ].map((node) => node.getAttribute("aria-label"));
    expect(labels).toEqual(["Details", "Close"]);
    expect(document.querySelector(".workspace-info")).toBeNull();
    expect(button(host)!.getAttribute("aria-expanded")).toBe("false");
    await act(async () => button(host)!.click());
    expect(button(host)!.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(".workspace-info")?.textContent).toBe(
      "SourceSample",
    );
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>('[aria-label="Close details"]')!
        .click(),
    );
    expect(button(host)!.getAttribute("aria-expanded")).toBe("false");
  });
});
