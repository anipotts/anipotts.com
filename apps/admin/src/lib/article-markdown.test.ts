import { describe, expect, it } from "vitest";
import {
  articleDocument,
  articleMarkdown,
  lockedKind,
} from "./article-markdown";

const locked = (source: string) =>
  articleDocument(source)
    ?.content?.filter((block) => block.type === "lockedBlock")
    .map((block) => block.attrs?.raw);

describe("article visual editing fidelity", () => {
  it.each([
    "# Heading\n\nA paragraph with **bold** and *italic*.",
    "## Heading\n\n[OpenAI](https://openai.com/)\n\n![Board](/images/board.jpg)",
    "1. first\n2. second\n\n> a quote",
    "```js\nconst value = '<tag>';\n```",
    "text\n\n---\n\nmore text",
  ])("keeps supported text and structure: %s", (source) => {
    expect(locked(source)).toEqual([]);
    expect(articleMarkdown(articleDocument(source)!)).not.toBe("");
  });
  it.each([
    "name | value\n--- | ---\none | two",
    "- [x] finished\n- [ ] pending",
    "[label][reference]\n\n[reference]: https://example.com",
    "<figure><img src='/image.jpg'><figcaption>Caption</figcaption></figure>",
    "text[^1]\n\n[^1]: note",
  ])("locks what it cannot draw, exactly as written: %s", (source) => {
    expect(locked(source)!.join("\n\n")).toBe(source);
  });
  it("keeps the text around a locked block for writing", () => {
    const source = "before\n\na | b\n--- | ---\none | two\n\nafter";
    expect(articleDocument(source)?.content?.map(({ type }) => type)).toEqual([
      "paragraph",
      "lockedBlock",
      "paragraph",
    ]);
  });
  it("names a locked block by what it is", () => {
    expect(lockedKind("a | b\n--- | ---\none | two")).toBe("Table");
    expect(lockedKind("- [ ] pending")).toBe("Checklist");
    expect(lockedKind("<b>x</b>")).toBe("HTML");
    expect(lockedKind("[^1]: note")).toBe("Footnote");
  });

  it.each(["\n", "\r\n"])(
    "allows trailing blank lines after a GIF without changing the source (%j)",
    (newline) => {
      const image =
        "![weekly usage fills](/images/editorial/" + "a".repeat(64) + ".gif)";
      const source = image + newline.repeat(4);
      expect(locked(source)).toEqual([]);
    },
  );

  it("keeps meaningful hard breaks when probing trailing blank lines", () => {
    const source = "first line  \nsecond line\n\n\n\n";
    expect(locked(source)).toEqual([]);
    expect(articleMarkdown(articleDocument(source)!)).toContain(
      "first line  \n",
    );
  });

  it("does not trim trailing blank lines inside an unclosed code fence", () => {
    expect(articleDocument("```js\nconst value = 1;\n\n\n\n")).toBeNull();
    expect(locked("```js\nconst value = 1;\n```\n\n\n\n")).toEqual([]);
  });

  it.each([
    "<details>Keep this HTML.</details>\n\n\n\n",
    "name | value\n--- | ---\none | two\n\n\n\n",
    "[label][reference]\n\n[reference]: https://example.com\n\n\n\n",
  ])("still protects unsupported syntax with trailing blanks: %s", (source) => {
    expect(locked(source)!.length).toBeGreaterThan(0);
  });
});
