import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  EditorialApp,
  matchingRecords,
  recentlyUpdated,
  type CatalogRecord,
} from "./EditorialApp";

const records = [
  {
    title: "agent notes",
    summary: "context and tools",
    status: "published",
    href: "/content/writing/agent-notes",
  },
  { title: "music", status: "draft", href: "/content/writing/music" },
];

describe("editorial catalog", () => {
  const datedRecords: CatalogRecord[] = [
    {
      title: "systems",
      status: "published",
      href: "/content/systemsPage/systems",
      updated: { at: "2026-09-01T10:00:00Z", source: "git" },
    },
    {
      ...records[0],
      updated: { at: "2026-08-01T10:00:00Z", source: "git" },
    },
    {
      ...records[1],
      updated: { at: "2026-09-08T10:00:00Z", source: "local" },
    },
    { title: "unknown", status: "draft", href: "/unknown" },
  ];
  it("orders records by update time without mutating input", () => {
    const sorted = recentlyUpdated(datedRecords);
    expect(sorted.map((item) => item.title)).toEqual([
      "music",
      "systems",
      "agent notes",
      "unknown",
    ]);
    expect(datedRecords[0].title).toBe("systems");
  });
  it("returns only the matching records, without hierarchy scaffolding", () => {
    const result = matchingRecords(datedRecords, "music", "draft");
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("music");
    expect(matchingRecords(datedRecords, "missing", "all")).toEqual([]);
  });
  it("finds a record by its address as well as its words", () => {
    const items = [
      { ...records[0], href: "/content/writing/lean-context" },
      { ...records[1], id: "shipping-notes" },
    ];
    expect(matchingRecords(items, "lean-context", "all")).toEqual([items[0]]);
    expect(matchingRecords(items, "shipping-notes", "all")).toEqual([items[1]]);
  });
  it("renders all pages as a flat table with a dedicated readable date column", () => {
    const html = renderToStaticMarkup(
      <EditorialApp
        title="content"
        localPreview
        siteUrl="http://anipotts.localhost:1355/"
        groups={[
          {
            name: "pages",
            href: "/content?group=pages",
            records: datedRecords,
          },
          {
            name: "systems",
            href: "/content?group=systems",
            records: [datedRecords[0]],
          },
        ]}
      />,
    );
    // The sidebar names each library by its route.
    expect(html).toContain('href="/content/pages"');
    expect(html).not.toContain("?group=");
    expect(html).not.toContain('role="tree"');
    expect(html).toMatch(/<h1[^>]*>content<\/h1>/);
    expect(html).toContain("Last activity");
    expect(html).not.toContain("recently updated first");
    expect(html).toContain(
      'href="/content/writing/music?returnTo=%2Fcontent%2Fpages"',
    );
    expect(html).toContain('class="workspace-time"');
    expect(html).toContain("Local edit");
    expect(html).toContain('dateTime="2026-09-08T10:00:00.000Z"');
    expect(html).not.toContain("·");
  });
  it("renders one missing-record heading and the Pages return link", () => {
    const html = renderToStaticMarkup(
      <EditorialApp
        title="record not found"
        localPreview
        siteUrl="https://anipotts.com/"
      />,
    );
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toContain("<h3");
    expect(html).toContain("record not found");
    expect(html).toContain('href="/content/pages"');
  });
  it("combines case-insensitive search and publication filters", () => {
    expect(matchingRecords(records, "  CONTEXT ", "published")).toEqual([
      records[0],
    ]);
    expect(matchingRecords(records, "context", "draft")).toEqual([]);
    expect(matchingRecords(records, "", "all")).toEqual(records);
    expect(matchingRecords(records, "missing", "all")).toEqual([]);
  });
  it("server renders accessible navigation, records, statuses, and theme controls", () => {
    const html = renderToStaticMarkup(
      <EditorialApp
        title="content"
        localPreview
        siteUrl="http://anipotts.localhost:1355/"
        selectedGroup="writing"
        groups={[{ name: "writing", href: "/content/writing", records }]}
      />,
    );
    expect(html).toContain(
      'href="/content/writing/music?returnTo=%2Fcontent%2Fwriting"',
    );
    expect(html).toContain("Continue draft");
    expect(html).toContain('aria-label="Writing records"');
    // Each navigation item carries its record count.
    expect(html).toMatch(
      new RegExp(
        `>Writing</span><span[^>]*><span[^>]*aria-label="${records.length} records">${records.length}<`,
      ),
    );
    // Desktop, controlled drawer and phone expose the same theme cycle.
    expect(html.match(/aria-label="Light theme"/g)).toHaveLength(3);
    expect(html).not.toContain("Visit site");
    expect(html).not.toContain("Log out");
    expect(html).not.toContain("·");
  });
  it("renders an empty collection with a usable empty state", () => {
    const html = renderToStaticMarkup(
      <EditorialApp
        title="writing"
        localPreview
        siteUrl="https://anipotts.com/"
        groups={[{ name: "writing", href: "/content/writing", records: [] }]}
      />,
    );
    expect(html).toContain("No records yet");
    expect(html).not.toContain("Clear filters");
  });
});

it.each([[records], [[]]])(
  "provides one explicit recovery action while retaining any available inventory",
  (availableRecords) => {
    const html = renderToStaticMarkup(
      <EditorialApp
        title="Writing"
        localPreview
        siteUrl="https://anipotts.com"
        inventoryError
        groups={[
          {
            name: "writing",
            href: "/content?group=writing",
            records: availableRecords,
          },
        ]}
      />,
    );
    expect(html).toContain("Private drafts couldn’t be loaded");
    expect(html.match(/aria-label="Reload"/g)).toHaveLength(1);
    expect(html).not.toContain(">Retry<");
    if (availableRecords.length) {
      expect(html).toContain("agent notes");
      expect(html).toContain("Draft status unavailable");
    } else expect(html).toContain("Records unavailable");
  },
);

it("reports published inventory errors independently of healthy private drafts", () => {
  const html = renderToStaticMarkup(
    <EditorialApp
      title="Writing"
      localPreview
      siteUrl="https://anipotts.com"
      inventoryStatus={{ published: "unavailable", drafts: "ready" }}
      groups={[
        {
          name: "writing",
          href: "/content/writing",
          records,
        },
      ]}
    />,
  );
  expect(html).toContain("Published content couldn’t be loaded");
  // An unread inventory is not an empty one.
  expect(html).not.toContain("editorial-nav-count");
  expect(html).not.toContain("Draft status unavailable");
  expect(html).toContain("agent notes");
});
it("titles each library page with its own name and no Overview heading", () => {
  for (const [selectedGroup, heading] of [
    ["website", "Pages"],
    ["writing", "Writing"],
    ["work", "Projects"],
  ]) {
    const html = renderToStaticMarkup(
      <EditorialApp
        title={heading}
        localPreview
        siteUrl="https://anipotts.com"
        selectedGroup={selectedGroup}
        groups={[{ name: selectedGroup, href: "/content/pages", records: [] }]}
      />,
    );
    expect(html).toMatch(new RegExp(`<h1[^>]*>${heading}</h1>`));
    expect(html).not.toMatch(/<h1[^>]*>Overview<\/h1>/);
  }
});

it("keeps shared phone navigation on new and open records without retired tabs", () => {
  const page = (props: Partial<React.ComponentProps<typeof EditorialApp>>) =>
    renderToStaticMarkup(
      <EditorialApp
        title="Writing"
        localPreview
        siteUrl="https://anipotts.com"
        {...props}
      />,
    );
  const library = page({
    selectedGroup: "writing",
    groups: [{ name: "writing", href: "/content/writing", records }],
  });
  expect(library).toContain("admin-phone-bar");
  expect(library).toContain("admin-navigation-drawer");
  expect(library).not.toContain("admin-phone-pages");
  expect(library).toContain('aria-label="Open navigation"');
  const locked = page({ newWriting: true });
  const record = page({ editorRecord: { kind: "writing", id: "agent-notes" } });
  expect(locked).toContain('placeholder="Title"');
  expect(record).toContain("editor-bar");
  for (const html of [locked, record]) {
    expect(html).toContain("admin-phone-bar");
    expect(html).toContain("admin-navigation-drawer");
    expect(html).toContain('data-record-page="true"');
    expect(html).toContain('aria-label="Open navigation"');
    expect(html).not.toContain("admin-phone-pages");
  }
});
