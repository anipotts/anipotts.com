import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ContentLibrary,
  byStatus,
  matchingRecords,
  recentlyUpdated,
  Updated,
} from "./ContentLibrary";
const rows = [
  {
    title: "Post",
    href: "/content/writing/b",
    status: "published",
    changesPending: true,
  },
  {
    title: "Post",
    href: "/content/writing/a",
    status: "published",
    changesPending: false,
  },
];
describe("Content library", () => {
  it("groups drafts before what is live, whichever was touched last", () => {
    const record = (href: string, status: string) => ({
      ...rows[0]!,
      href,
      status,
    });
    expect(
      byStatus([
        record("a", "published"),
        record("b", "draft"),
        record("c", "published"),
        record("d", "unheard-of"),
      ]).map(({ href }) => href),
    ).toEqual(["b", "a", "c", "d"]);
  });

  it("shows which records have edits the website does not", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        groups={[
          { name: "writing", href: "/content?group=writing", records: rows },
        ]}
        selectedGroup="writing"
      />,
    );
    expect(html).toContain('aria-label="Post, unpublished edits"');
    expect(html).toContain('aria-label="Post"');
    // A row always opens the page itself, never the Publish sheet.
    expect(html).not.toContain("view=review");
    expect(html.indexOf("/content/writing/b?")).toBeLessThan(
      html.indexOf("/content/writing/a?"),
    );
    expect(matchingRecords(rows, "", "changes")).toEqual([rows[0]]);
    expect(matchingRecords(rows, "", "published")).toEqual(rows);
  });
  it("applies initial URL filters in server markup and retains return context", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        initialSearch="?group=writing&q=missing&theme=dark"
        groups={[
          { name: "writing", href: "/content?group=writing", records: rows },
        ]}
      />,
    );
    expect(html).toContain("No matching records");
    expect(html).toContain("0 matching of 2");
    expect(html).toContain('value="missing"');
    expect(html).not.toContain("/content/writing/b");
  });
  it("breaks equal-title/date ties by record identity without mutating inventory", () => {
    expect(recentlyUpdated(rows).map((row) => row.href)).toEqual([
      rows[1].href,
      rows[0].href,
    ]);
    expect(rows[0].href).toBe("/content/writing/b");
  });
  it("distinguishes unavailable and empty inventory", () => {
    const groups = [
      { name: "writing", href: "/content?group=writing", records: [] },
    ];
    const failed = renderToStaticMarkup(
      <ContentLibrary groups={groups} inventoryError />,
    );
    expect(failed).toContain("Records unavailable");
    expect(failed).not.toContain("No records yet");
    expect(renderToStaticMarkup(<ContentLibrary groups={groups} />)).toContain(
      "New article",
    );
  });
});

describe("Quiet Precision library rows", () => {
  it("marks unpublished edits and keeps the way back to the same list", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        initialSearch="?group=work&q=Chained&sort=updated"
        selectedGroup="work"
        groups={[
          {
            name: "work",
            href: "/content?group=work",
            records: [
              {
                title: "ChainedChat",
                href: "/content/projects/chainedchat",
                collection: "projects",
                status: "listed",
                changesPending: true,
                summary: "Shared context across models",
                changedFields: ["Subtitle", "Card copy"],
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain("Listed");
    expect(html).toContain("editorial-pending-label");
    expect(html).toContain('aria-label="ChainedChat, unpublished edits"');
    expect(html).toContain(
      "returnTo=%2Fcontent%2Fprojects%3Fq%3DChained%26sort%3Dupdated",
    );
    expect(html).toContain(
      'href="/content/new-project?returnTo=%2Fcontent%2Fprojects%3Fq%3DChained%26sort%3Dupdated"',
    );
    expect(html).toContain('class="workspace-row-mark"');
    expect(html).not.toContain("editorial-record-exception");
    // The whole row opens the record: no separate action column.
    expect(html).not.toContain("editorial-record-action");
    expect(html).toContain("Shared context across models");
    expect(html).not.toContain("Next step");
  });
  it("names every row by its title alone", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        selectedGroup="writing"
        groups={[
          {
            name: "writing",
            href: "/content?group=writing",
            records: [
              {
                title: "Private article",
                href: "/content/writing/private",
                status: "draft",
              },
              {
                title: "Published article",
                href: "/content/writing/public",
                status: "published",
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain('aria-label="Private article"');
    expect(html).toContain('aria-label="Published article"');
    // The Draft chip says it; no line repeats it.
    expect(html).not.toContain("Unpublished draft");
    expect(html).not.toContain("Up to date");
    expect(html).not.toContain("view=review");
  });
  it("does not guess about edits when private drafts are unavailable", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        inventoryError
        selectedGroup="writing"
        groups={[
          {
            name: "writing",
            href: "/content?group=writing",
            records: [
              {
                title: "Public article",
                href: "/content/writing/public",
                status: "published",
                changesPending: true,
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain("Published");
    // A glyph named on hover, not a line of text on every row.
    expect(html).toContain('aria-label="Draft status unavailable"');
    expect(html).toContain('title="Draft status unavailable"');
    expect(html).toContain('aria-label="Public article"');
    expect(html).not.toContain("npublished edits");
    expect(html).not.toContain("Up to date");
  });
  it("renders one shared search and filter toolbar before the table, with no resume strip", () => {
    const records = ["One", "Two", "Three"].map((title, index) => ({
      title,
      href: `/content/writing/${title.toLowerCase()}`,
      status: "draft",
      updated: {
        at: `2026-09-1${index}T12:00:00Z`,
        source: "private" as const,
      },
    }));
    const html = renderToStaticMarkup(
      <ContentLibrary
        groups={[{ name: "pages", href: "/content", records }]}
      />,
    );
    expect(html).not.toContain("editorial-resume");
    expect(html).not.toContain("Recently edited</");
    expect(html).toContain("workspace-table");
    expect(html.indexOf("workspace-filter-bar")).toBeLessThan(
      html.indexOf("workspace-search"),
    );
    expect(html.indexOf("workspace-search")).toBeLessThan(
      html.indexOf("workspace-filters"),
    );
    expect(html.indexOf("workspace-filters")).toBeLessThan(
      html.indexOf("openai-table"),
    );
  });
  it("keeps unknown timestamps explicit and never renders an invalid date", () => {
    expect(
      renderToStaticMarkup(<Updated updated={undefined} column />),
    ).toContain("Not recorded");
    const html = renderToStaticMarkup(
      <Updated column updated={{ at: "not-a-date", source: "private" }} />,
    );
    expect(html).toContain("Not recorded");
    expect(html).not.toContain("Invalid Date");
  });
  it("preserves review-only destinations and escapes unusual record text", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        groups={[
          {
            name: "issues",
            href: "/issues",
            records: [
              {
                title: "雨 <script>unsafe</script>",
                href: "/issues/example",
                status: "review",
                summary: "A long_".repeat(40),
                capabilities: {
                  editable: false,
                  previewable: false,
                  reviewOnly: true,
                },
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain('href="/issues/example');
    expect(html).toContain('aria-label="雨');
    expect(html).not.toContain("<script>");
  });
});

describe("Row actions", () => {
  it("opens changed records in the editor and returns to the library route", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        groups={[
          {
            name: "pages",
            href: "/content/pages",
            records: [
              {
                title: "A revised project",
                href: "/content/projects/example",
                status: "listed",
                changesPending: true,
                updated: { at: "2026-09-13T12:00:00Z", source: "private" },
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain(
      'href="/content/projects/example?returnTo=%2Fcontent%2Fpages"',
    );
    expect(html).toContain('aria-label="A revised project, unpublished edits"');
  });

  it("names the record kind even when a summary replaces the section", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        groups={[
          {
            name: "everything",
            href: "/content",
            records: [
              {
                title: "A project",
                href: "/content/projects/example",
                status: "listed",
                summary: "A summary that takes the section label's place.",
              },
              {
                title: "An article",
                href: "/content/writing/example",
                status: "published",
                summary: "Another summary.",
              },
            ],
          },
        ]}
      />,
    );
    // The glyph is the only remaining kind signal, so the kind must be text.
    expect(html).toContain("Project");
    expect(html).toContain("Article");
    expect(html).toContain('title="Project"');
    expect(html).toContain('title="Article"');
    // No Kind column repeats the tile, and no action column follows.
    expect(html).not.toContain(">Kind<");
    expect(html).not.toContain(">Action<");
  });
  it("keeps ordinary pending evidence simple even when field details are available", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        selectedGroup="writing"
        groups={[
          {
            name: "writing",
            href: "/content/writing",
            records: [
              {
                title: "Pending",
                href: "/content/writing/test",
                status: "published",
                changesPending: true,
                changedFields: ["title", "summary", "hero", "seo", "links"],
              },
            ],
          },
        ]}
      />,
    );
    expect(html).toContain("Unpublished edits");
    expect(html).not.toContain("title, summary");
    expect(html).not.toContain("+3");
  });
});

describe("table language", () => {
  const mixed = [
    { title: "Live", href: "/content/writing/live", status: "published" },
    { title: "Draft", href: "/content/writing/draft", status: "draft" },
    {
      title: "Pending",
      href: "/content/writing/pending",
      status: "published",
      changesPending: true,
    },
    { title: "Quiet", href: "/content/writing/quiet", status: "hidden" },
  ];
  it("groups publication state without repeating it in row metadata", () => {
    const html = renderToStaticMarkup(
      <ContentLibrary
        groups={[
          { name: "writing", href: "/content?group=writing", records: mixed },
        ]}
        selectedGroup="writing"
      />,
    );
    expect(html).not.toContain('data-column="status"');
    expect(html).not.toContain('class="workspace-row-mark"');
    expect(html).toContain("Unpublished edits");
    expect(html).toContain("Published");
    expect(html).toContain("Drafts");
    expect(html).toMatch(/Published \/ saved|Last activity/);
    expect(html).toContain("4 articles");
    expect(html).not.toContain("4 loaded, 4 total");
  });
});

it("keeps deleted records out of every list but their own", () => {
  const records = [
    { title: "Kept", href: "/content/writing/kept", status: "draft" },
    { title: "Gone", href: "/content/writing/gone", status: "deleted" },
  ];
  expect(matchingRecords(records, "", "all")).toEqual([records[0]]);
  expect(matchingRecords(records, "gone", "all")).toEqual([]);
  expect(matchingRecords(records, "", "deleted")).toEqual([records[1]]);
  const html = renderToStaticMarkup(
    <ContentLibrary
      selectedGroup="writing"
      groups={[{ name: "writing", href: "/content/writing", records }]}
    />,
  );
  expect(html).toContain("1 article");
  expect(html).not.toContain("Gone");
});
