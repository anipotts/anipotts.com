import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { recordPanelMode } from "./RecordPanel";
import { ArticleSettings } from "./ArticleSettings";
import { RecordAddress } from "./RecordAddress";

describe("record inspector budgets", () => {
  it("opens beside the editor from the width a right panel does", () => {
    expect(recordPanelMode(1160)).toBe("inspector");
    expect(recordPanelMode(1159)).toBe("drawer");
    expect(recordPanelMode(641)).toBe("drawer");
    expect(recordPanelMode(640)).toBe("sheet");
  });
});

describe("article properties", () => {
  const source =
    "---\ntitle: Sample\nstatus: draft\nslug: stable-address\ntags: [math, notes]\n---\nBody stays here.\n";
  it("renders fields directly for the inspector while retaining stable address and validation", () => {
    const html = renderToStaticMarkup(
      <ArticleSettings
        disclosure={false}
        source={source}
        errors={new Map([["tags", "Too many tags"]])}
        onChange={() => {}}
        disabled
      />,
    );
    // Publish decides this, so there is nothing to choose.
    expect(html).not.toContain("Draft, hidden from the website");
    expect(html).toContain("Too many tags");
    expect(html).toContain("disabled");
    expect(html).not.toContain("astryx-collapsible");
    expect(html).not.toContain("Body stays here.");
  });
  it("says what happens to old links", () => {
    const address = (publishedSource?: string) =>
      renderToStaticMarkup(
        <RecordAddress
          record={{ kind: "writing", id: "original-id" }}
          source={source}
          address="stable-address"
          publishedSource={publishedSource}
          onChange={() => {
            throw new Error("must not rewrite source");
          }}
        />,
      );
    expect(address()).toContain('value="stable-address"');
    expect(address()).not.toContain("forward");
    expect(address("---\ntitle: Synthetic\n---\n")).toContain(
      "Old links will forward here",
    );
    expect(
      address("---\ntitle: Synthetic\nslug: stable-address\n---\n"),
    ).toContain("Changing it keeps old links working");
  });
  it("retains disclosure by default for existing callers", () => {
    const html = renderToStaticMarkup(
      <ArticleSettings
        source={source}
        errors={new Map()}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Properties");
    expect(html).toContain("astryx-collapsible");
  });
});
