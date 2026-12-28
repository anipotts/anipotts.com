import { describe, expect, it } from "vitest";
import {
  inlineHtml,
  inlinePlainText,
  parseInline,
  safeInlineUrl,
} from "./inline";

describe("inline editorial text", () => {
  it("keeps link destinations independent of label spelling and case", () => {
    const text =
      "[![](/images/brand/bad-habit-favicon.png)Our bad habits](https://ourbadhabit.com/)";
    expect(inlineHtml(text)).toContain('href="https://ourbadhabit.com/"');
    expect(inlineHtml(text)).toContain("bad habits</a>");
    expect(inlinePlainText(text)).toBe("Our bad habits");
  });
  it("draws a linked name with its logo as one badge, logo first", () => {
    const value =
      "at [structured ai](https://getstructured.ai/) ![](/images/brand/structured-ai-mark.svg) ([F25](https://www.ycombinator.com/) ![YC](/images/brand/ycombinator-favicon.ico)) and [our bad habit](https://ourbadhabit.com/) [![](/images/brand/bad-habit-favicon.png)](https://ourbadhabit.com/), an [atlantic records ![](/images/brand/atlantic-records-logo-cropped.png)](https://www.atlanticrecords.com/)venture.";
    const html = inlineHtml(value, true, { badges: true });
    expect(html.match(/<a class="name-badge"/g)).toHaveLength(4);
    expect(html.match(/<a /g)).toHaveLength(4);
    expect(html).toMatch(/<img [^>]+alt="YC"[^>]*> <span>F25<\/span><\/a>\)/);
    // The name reads the same however the logo was typed, and never runs into
    // the word or the comma after it.
    expect(html.replace(/<[^>]+>/g, "").replace(/ +/g, " ")).toBe(
      "at structured ai ( F25) and our bad habit, an atlantic records venture.",
    );
    expect(inlineHtml(value)).not.toContain("name-badge");
    expect(inlineHtml(value, false, { badges: true })).not.toContain("<a ");
  });
  it("leaves phrases, bare logos and logos for the next word as they were", () => {
    for (const value of [
      "[the FAA halted departures nationwide ![](/images/brand/npm-icon.svg)](https://www.faa.gov/)",
      "[a post](https://example.com/) ![](/images/work/photo.webp)",
      "[studio](https://example.com/) ![YC](/images/brand/ycombinator-favicon.ico)F25",
      "[![](/images/brand/npm-icon.svg)](https://www.npmjs.com/)",
    ])
      expect(inlineHtml(value, true, { badges: true })).toBe(inlineHtml(value));
  });
  it("does not say a name twice when the logo's description repeats it", () => {
    expect(
      inlineHtml(
        "[![NPM](/images/brand/npm-icon.svg)npm](https://www.npmjs.com/)",
        true,
        { badges: true },
      ),
    ).toContain('alt=""');
  });
  it("keeps separate links with distinct labels or destinations", () => {
    const named = "[studio](https://example.com/)";
    const separateLinks = [
      "[contact](https://example.com/)",
      "[![album](/album.png)](https://example.com/)",
      "[![](/logo.png)](https://example.org/)",
      "and [![](/logo.png)](https://example.com/)",
    ];
    for (const link of separateLinks) {
      const value = `${named} ${link}`;
      expect(inlineHtml(value, true, { badges: true })).toBe(inlineHtml(value));
    }
  });
  it("renders bold, underline, italic, links and images while keeping metadata plain", () => {
    const value =
      "**Build** *carefully* with <u>time</u> ([![YC](/images/yc.ico)F25](https://ycombinator.com)).";
    const html = inlineHtml(value);
    expect(html).toContain("<strong>Build</strong>");
    expect(html).toContain("<em>carefully</em>");
    expect(html).toContain("<u>time</u>");
    expect(html).toContain("F25</span></a>).");
    expect(inlinePlainText(value)).toBe("Build carefully with time (YC F25).");
  });
  it("escapes raw HTML and drops unsafe destinations", () => {
    const value =
      "<script>alert(1)</script> [bad](javascript:alert) ![alt](data:image/png;base64,abcd)";
    const html = inlineHtml(value);
    expect(html).not.toMatch(/<script|href=|src=/);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("alt");
    for (const href of [
      "//evil.com",
      "javascript:alert(1)",
      "data:image/svg+xml,test",
      "/\\evil.com",
      "https://user:password@host.com",
    ])
      expect(safeInlineUrl(href)).toBe(false);
  });
  it("does not nest anchors in clickable cards", () => {
    expect(inlineHtml("[**more**](https://example.com)", false)).toBe(
      "<strong>more</strong>",
    );
  });
  it("keeps parentheses adjacent to the badge without injected whitespace", () => {
    expect(inlineHtml("(![YC](/images/yc.ico)F25)")).toMatch(
      />F25\)<\/|>F25\)$/,
    );
    expect(
      parseInline("hello\nthere").some((node) => node.type === "break"),
    ).toBe(true);
  });
});
