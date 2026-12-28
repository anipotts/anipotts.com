// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecordHeader } from "./RecordHeader";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function markup(node: React.ReactElement) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(node);
  return host;
}

describe("shared action and record hierarchy", () => {
  it("uses a page or panel heading without losing the full record name", () => {
    const host = markup(
      <RecordHeader
        title="A long record name"
        level={2}
        titleContent="A long record"
        actions={<button>Close record</button>}
      />,
    );
    expect(host.querySelector("h1")).toBeNull();
    expect(host.querySelector("h2 [title]")?.getAttribute("title")).toBe(
      "A long record name",
    );
    expect(host.querySelector("button")?.textContent).toBe("Close record");
  });
});
