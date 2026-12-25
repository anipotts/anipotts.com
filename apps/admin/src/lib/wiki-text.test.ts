import { describe, expect, it } from "vitest";
import {
  parseWikiBody,
  parseWikiInline,
  wikiDate,
  wikiPlain,
  wikiSlug,
} from "./wiki-text";

describe("article text", () => {
  it("reads links, citations, emphasis and code, and leaves the rest as text", () => {
    expect(
      parseWikiInline(
        "**Robin** met [[garden-planner#Beds|the *plan*]].[^card] Run `a*b*c` at 3 * 4 * 5, see [site](https://example.com/a).",
      ),
    ).toEqual([
      { type: "strong", children: [{ type: "text", text: "Robin" }] },
      { type: "text", text: " met " },
      {
        type: "wiki",
        slug: "garden-planner",
        anchor: "beds",
        label: "the *plan*",
      },
      { type: "text", text: "." },
      { type: "cite", id: "card" },
      { type: "text", text: " Run " },
      { type: "code", text: "a*b*c" },
      { type: "text", text: " at 3 * 4 * 5, see " },
      {
        type: "link",
        href: "https://example.com/a",
        children: [{ type: "text", text: "site" }],
      },
      { type: "text", text: "." },
    ]);
  });

  it("never turns an unsafe address or markup into a link or element", () => {
    const source = "[x](javascript:alert(1)) <img src=x onerror=alert(1)>";
    expect(parseWikiInline(source)).toEqual([{ type: "text", text: source }]);
  });

  it("nests sections, keeps privacy on subsections and makes anchors unique", () => {
    const body = parseWikiBody(
      "Lead.\n\n## Work\n\nOne.\n\n### Notes\n\n## Family {intimate}\n\n### Notes\n\nTwo.\n\n## After\n",
    );
    expect(body.lead).toHaveLength(1);
    expect(body.sections.map(({ id, intimate }) => [id, intimate])).toEqual([
      ["work", false],
      ["family", true],
      ["after", false],
    ]);
    expect(body.sections[0]!.children[0]!.id).toBe("notes");
    expect(body.sections[1]!.children[0]).toMatchObject({
      id: "notes-2",
      intimate: true,
    });
  });

  it("keeps a labeled link whole inside a table cell", () => {
    const [table] = parseWikiBody(
      "| Name | Year | |\n| --- | :-: | --- |\n| [[a-b|A B]] | 2025 | |\n",
    ).lead;
    if (table?.type !== "table") throw new Error("not a table");
    expect(table.head.map(wikiPlain).slice(0, 2)).toEqual(["Name", "Year"]);
    expect(table.rows[0]!.map(wikiPlain).slice(0, 2)).toEqual(["A B", "2025"]);
  });

  it("reads nested lists, quotes and fenced code", () => {
    const { lead } = parseWikiBody(
      "3. one\n   - inner\n4. two\n\n> said\n> once\n\n```\n## not a heading\n```\n",
    );
    expect(lead.map((block) => block.type)).toEqual(["list", "quote", "code"]);
    expect(lead[0]).toMatchObject({ ordered: true, start: 3 });
    const [list, quote, code] = lead;
    if (list?.type !== "list" || quote?.type !== "quote") throw new Error();
    expect(wikiPlain(list.items[0]!.children[0]!.content)).toBe("inner");
    expect(wikiPlain(quote.paragraphs[0]!)).toBe("said once");
    expect(code).toMatchObject({ text: "## not a heading" });
  });

  it("names anchors and dates as System does", () => {
    expect(wikiSlug("Café & Robin's 2nd")).toBe("cafe-robins-2nd");
    expect(wikiDate("2025-08-04")).toBe("August 4, 2025");
    expect(wikiDate("2025-08")).toBe("August 2025");
    expect(wikiDate("2025")).toBe("2025");
  });
});
