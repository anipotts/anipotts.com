// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import opsSample from "../../fixtures/ops_v1.sample.json";
import { createFixtureReader } from "../../lib/data-fixture-reader";
import { dialogs, infoFacts } from "../astryx/test-panel-info";
import { SourcesExplorer } from "./SourcesView";
import { columnWidths } from "../workspace/column-widths.fixture";

// Synthetic source rows in System's shapes; no personal data.
const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const source = (id: string, extra: Record<string, unknown> = {}) => ({
  source_id: id,
  first_observed_at: ago(90_000),
  last_observed_at: ago(30),
  record_count: 5,
  revision_count: 6,
  ...extra,
});
const discovered = (id: string, extra: Record<string, unknown> = {}) =>
  source(id, {
    first_observed_at: null,
    last_observed_at: null,
    record_count: 0,
    revision_count: 0,
    ...extra,
  });
const sources = [
  // pc.writer in System's sample: ok, with a 75 minute budget.
  source("ani-browsing", {
    status: "current",
    host: "ap-pro",
    collection: "live",
    job: "pc.writer",
    last_success_at: ago(15),
  }),
  // pc.snapshot in System's sample: stale.
  source("ani-messages-1to1", {
    status: "current",
    host: "ap-pro",
    collection: "live",
    job: "pc.snapshot",
    last_success_at: ago(600),
  }),
  // As the reader serves it since system#231.
  source("ani-health", {
    status: "excluded",
    first_observed_at: "2026-09-22T17:44:54.119Z",
    last_observed_at: "2026-09-22T17:44:53.979Z",
    record_count: 0,
    revision_count: 92,
  }),
  // No status: an older reader.
  source("ani-contacts"),
  source("ani-contact-identity-map", { record_count: 1200 }),
  source("ani-food-orders", { collection: "one_shot" }),
  discovered("gmail-work"),
  discovered("gmail-school", { discovered_count: 40 }),
  discovered("gmail-personal"),
  ...Array.from({ length: 20 }, (_, index) =>
    discovered(`notes-extra-${index}`),
  ),
];

let root: Root;
let host: HTMLElement;
const settle = async () => {
  for (let i = 0; i < 4; i++)
    await act(async () => {
      for (let j = 0; j < 5; j++) await Promise.resolve();
    });
};
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

/** Sources with its route held here, as the shell holds it. */
function Sources(
  props: Omit<
    React.ComponentProps<typeof SourcesExplorer>,
    "route" | "navigate"
  >,
) {
  const [id, setId] = React.useState<string | null>(null);
  return (
    <SourcesExplorer
      {...props}
      route={{ view: "sources", id }}
      navigate={(href) =>
        setId(new URL(href, "https://admin.invalid").searchParams.get("source"))
      }
    />
  );
}

async function render(withOps = true) {
  const onCount = vi.fn();
  const reader = createFixtureReader({ status: {}, records: [], sources });
  await act(async () =>
    root.render(
      <Sources
        reader={reader}
        onCount={onCount}
        ops={withOps ? { enabled: false, fixture: opsSample } : undefined}
      />,
    ),
  );
  await settle();
  return onCount;
}
const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) =>
      item.getAttribute("aria-label") === name ||
      item.textContent?.trim().startsWith(name),
  );

describe("Sources by connector", () => {
  it("keeps columns and widths stable when device and sync metadata arrive", async () => {
    const fixture = createFixtureReader({ status: {}, records: [], sources });
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reader: typeof fixture = async (request) => {
      await waiting;
      return fixture(request);
    };
    await act(async () => root.render(<Sources reader={reader} />));
    const schema = () => {
      const table = host.querySelector('table[aria-label="Sources" i]')!;
      return {
        titles: [...table.querySelectorAll("thead th")].map(
          (cell) => cell.textContent,
        ),
        widths: columnWidths(table),
      };
    };
    const pending = schema();
    expect(pending.titles).toEqual([
      "Source",
      "Covers",
      "Device",
      "State",
      "Records",
      "Last sync",
    ]);
    expect(host.querySelector("[data-loading-row]")).not.toBeNull();
    await act(async () => release());
    await settle();
    expect(host.querySelector("[data-loading-row]")).toBeNull();
    expect(schema()).toEqual(pending);
  });

  it("A-4: reads every page and groups by lifecycle, discovered last and folded", async () => {
    const onCount = await render();
    // 28 rows over two fixture pages of 20.
    expect(onCount).toHaveBeenLastCalledWith(sources.length);
    const headings = [...host.querySelectorAll("th[scope=rowgroup]")].map(
      (cell) => cell.querySelector("button > span")?.textContent,
    );
    expect(headings.slice(0, 5)).toEqual([
      // Messages' job is stale in System's sample.
      "Needs attention",
      "Syncing",
      "Imported once",
      // Records but no status or lifecycle from System: not "Connected".
      "Status not reported",
      "Excluded",
    ]);
    expect(headings[5]).toContain("Discovered, not connected");
    const fold = [
      ...host.querySelectorAll<HTMLButtonElement>(".workspace-group-toggle"),
    ].find((button) =>
      button.textContent?.includes("Discovered, not connected"),
    )!;
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toContain("Gmail");
    // The folded heading counts the 23 discovered sources, not the two
    // family rows it draws or the 25 it draws open.
    expect(fold.textContent).toContain("23");
    await act(async () => fold.click());
    await act(async () => button("Gmail, 3 accounts")!.click());
    expect(fold.textContent).toContain("23");
    // A discovered source shows no 0/0 figures and no invented last sync.
    const gmail = button("Gmail, 3 accounts")!.closest("tr")!;
    expect(gmail.textContent).not.toMatch(/\b0\b/);
    expect(gmail.textContent).not.toContain("Never");
  });

  it("mirrors each live source's job, and always in words", async () => {
    await render();
    const table = host.querySelector('table[aria-label="Sources"]')!;
    // Browsing's job is ok; Messages' job is stale in System's sample.
    expect(table.textContent).toContain("Up to date");
    expect(table.textContent).toContain("Behind");
    expect(table.textContent).not.toContain("Failed");
    expect(table.textContent).not.toContain("Unjudged");
  });

  it("A-7: calls a live source Unjudged, never Live, without the ops snapshot", async () => {
    await render(false);
    const table = host.querySelector('table[aria-label="Sources"]')!;
    expect(table.textContent).not.toContain("Behind");
    expect(table.textContent).not.toContain("Up to date");
    expect(table.textContent).toContain("Unjudged");
  });

  it("A-3: shows an excluded source apart, with no records to open", async () => {
    await render();
    const heading = [...host.querySelectorAll("th[scope=rowgroup]")].find(
      (cell) => cell.querySelector("button > span")?.textContent === "Excluded",
    )!;
    const row = heading.closest("tr")!.nextElementSibling!;
    expect(row.textContent).toContain("Excluded");
    const cells = [...row.querySelectorAll("td")].map(
      (cell) => cell.querySelector(".admin-table-value")?.textContent,
    );
    expect(cells).toContain("0");
    await act(async () => row.querySelector("a")!.click());
    const panel = host.querySelector(".admin-split-panel")!;
    // Its records are withdrawn; the revisions System keeps are counted.
    expect(panel.textContent).toContain("92");
    expect(panel.textContent).not.toContain("Show its records");
  });

  it("A-3: names each status System serves, and Live only for current", async () => {
    const reader = createFixtureReader({
      status: {},
      records: [],
      sources: [
        source("ani-food-orders", { status: "current", collection: "live" }),
        source("manual", { status: "partial", collection: "unknown" }),
        source("ani-github-ledger", { status: "pending", collection: "live" }),
        source("photos-pro", { status: "unavailable", collection: "live" }),
        source("calendar-work", { status: "failed", collection: "live" }),
        source("meeting-notes", { status: "paused", collection: "live" }),
        source("ani-self-profile", {
          status: "sometime-soon",
          collection: "one_shot",
        }),
        source("ani-health", {
          status: "excluded",
          collection: "unknown",
          record_count: 0,
        }),
        discovered("gmail-work", {
          status: "discovered",
          collection: "discovered",
        }),
      ] as typeof sources,
    });
    await act(async () => root.render(<Sources reader={reader} />));
    await settle();
    const table = host.querySelector('table[aria-label="Sources"]')!;
    expect(table.textContent!.match(/Up to date/g)).toHaveLength(1);
    expect(
      host.querySelector('a[aria-label="Food orders"]')!.closest("tr")!
        .textContent,
    ).toContain("Up to date");
    for (const label of [
      "Pending",
      "Partial",
      "Unavailable",
      "Failed",
      "Paused",
      "Unjudged",
      "Excluded",
    ])
      expect(table.textContent).toContain(label);
    // The group follows the status: nothing Failed sits under Live, and
    // nothing here reads as not reported.
    const cells = [...host.querySelectorAll("th[scope=rowgroup]")];
    const headings = cells.map(
      (cell) => cell.querySelector("button > span")?.textContent,
    );
    expect(headings.slice(0, 5)).toEqual([
      "Needs attention",
      "Syncing",
      "Connected",
      "Paused",
      "Excluded",
    ]);
    const under = (heading: string) => {
      const texts: string[] = [];
      let row =
        cells[headings.indexOf(heading)]!.closest("tr")!.nextElementSibling;
      while (row && !row.querySelector("th[scope=rowgroup]")) {
        texts.push(row.textContent ?? "");
        row = row.nextElementSibling;
      }
      return texts.join(" | ");
    };
    expect(under("Syncing")).toContain("Food orders");
    expect(under("Syncing")).not.toMatch(/Failed|Paused|Unjudged|Unavailable/);
    for (const label of ["Failed", "Unavailable", "Unjudged"])
      expect(under("Needs attention")).toContain(label);
    expect(under("Paused")).toContain("Paused");
    expect(under("Connected")).toContain("Pending");
    expect(under("Connected")).toContain("Partial");
    // Partial and Pending carry System's meaning as their tooltip.
    expect(
      table.querySelector('.sources-state-hint[title^="Its records are here"]'),
    ).not.toBeNull();
    expect(
      table.querySelector('.sources-state-hint[title^="A sync started"]'),
    ).not.toBeNull();
  });

  it("A-3: files a current source with no collection under Connected as Unjudged, never Live", async () => {
    // manual on prod: current, with a catalog entry that names no collection.
    const reader = createFixtureReader({
      status: {},
      records: [],
      sources: [
        source("ani-github-ledger", { status: "current", collection: "live" }),
        source("manual", { status: "current", collection: "unknown" }),
        source("ani-food-orders", {
          status: "current",
          collection: "one_shot",
        }),
      ] as typeof sources,
    });
    await act(async () => root.render(<Sources reader={reader} />));
    await settle();
    const cells = [...host.querySelectorAll("th[scope=rowgroup]")];
    const headings = cells.map(
      (cell) => cell.querySelector("button > span")?.textContent,
    );
    expect(headings).toEqual(["Syncing", "Connected", "Imported once"]);
    const under = (heading: string) => {
      const rows: Element[] = [];
      let row =
        cells[headings.indexOf(heading)]!.closest("tr")!.nextElementSibling;
      while (row && !row.querySelector("th[scope=rowgroup]")) {
        rows.push(row);
        row = row.nextElementSibling;
      }
      return rows;
    };
    const live = under("Syncing");
    expect(live).toHaveLength(1);
    expect(live[0]!.textContent).toContain("ani-github-ledger");
    expect(live[0]!.textContent).not.toContain("manual");
    const connected = under("Connected");
    expect(connected).toHaveLength(1);
    expect(connected[0]!.textContent).toContain("manual");
    expect(connected[0]!.textContent).toContain("Unjudged");
    expect(connected[0]!.textContent).not.toContain("Up to date");
    expect(under("Imported once")[0]!.textContent).toContain("ani-food-orders");
  });

  // A-3: the newest record's observation is not a sync (Messages read
  // "Last sync 6d ago" while its intake passed 16m ago).
  it("A-3: keeps the sync header fixed and uses only System's last_success_at for values", async () => {
    await render();
    const heads = () =>
      [...host.querySelectorAll('table[aria-label="Sources"] thead th')].map(
        (cell) => cell.textContent,
      );
    // The fixture's live sources carry last_success_at.
    expect(heads()).toContain("Last sync");
    // The live reader today: no source sends last_success_at.
    const reader = createFixtureReader({
      status: {},
      records: [],
      sources: sources.map((item) => {
        const { last_success_at: _gone, ...rest } = item as Record<
          string,
          unknown
        >;
        return rest;
      }) as typeof sources,
    });
    await act(async () => root.render(<Sources reader={reader} />));
    await settle();
    expect(heads()).toContain("Last sync");
    const contacts = host
      .querySelector('a[aria-label="Contacts"], button[aria-label^="Contacts"]')
      ?.closest("tr");
    expect(contacts?.textContent).toContain("30m ago");
  });

  it("keeps large reader counts compact without losing the exact accessible value", async () => {
    const reader = createFixtureReader({
      status: {},
      records: [],
      sources: [
        source("ani-browsing", {
          record_count: 1_234_567,
          revision_count: 1_234_568,
        }),
      ] as typeof sources,
    });
    await act(async () => root.render(<Sources reader={reader} />));
    await settle();
    const cell = host.querySelector('.workspace-figure[title="1,234,567"]')!;
    expect(cell.querySelector('[aria-hidden="true"]')!.textContent).toBe(
      "1.2M",
    );
    expect(cell.querySelector(".sr-only")?.textContent).toBe("1,234,567");
  });

  it("opens a source in the panel: its last sync, its schedule and its records", async () => {
    const reader = createFixtureReader({
      status: {},
      records: [],
      sources: [
        source("ani-browsing", {
          status: "partial",
          collection: "live",
          interval_seconds: 3600,
          last_sync_at: ago(20),
          last_sync_records: 0,
          job: "pro.pc-send",
        }),
      ] as typeof sources,
    });
    await act(async () => root.render(<Sources reader={reader} />));
    await settle();
    const link = host.querySelector<HTMLAnchorElement>(
      'a[aria-label="Browsing"]',
    )!;
    expect(link.getAttribute("href")).toBe("/data/sources?source=ani-browsing");
    expect(link.getAttribute("title")).toBe("ani-browsing");
    await act(async () => link.click());
    expect(link.getAttribute("aria-current")).toBe("true");
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const panel = host.querySelector('[aria-label="Browsing details"]')!;
    expect(panel.querySelector(".workspace-record-subline")?.textContent).toBe(
      "Up to dateSynced 20m ago",
    );
    // How it syncs is behind Details.
    dialogs();
    await act(async () =>
      panel.querySelector<HTMLButtonElement>('[aria-label="Details"]')!.click(),
    );
    const facts = infoFacts(document.querySelector(".workspace-info")!);
    expect(facts).toMatchObject({
      "Last sync": "20m ago, nothing new",
      Schedule: "Every hour",
      Job: "pro.pc-send",
    });
    expect(facts["Next sync"]).toMatch(/^in (39|40)m$/);
    expect(
      panel.querySelector('a[href="/data/records?source=ani-browsing"]')
        ?.textContent,
    ).toContain("Show its records");
    await act(async () =>
      panel
        .querySelector<HTMLButtonElement>('[aria-label="Back to sources"]')!
        .click(),
    );
    // Opening it added an entry, so closing goes back to the list.
    expect(back).toHaveBeenCalledOnce();
  });

  it("says so when a link names a source that is not there", async () => {
    const reader = createFixtureReader({ status: {}, records: [], sources });
    await act(async () =>
      root.render(
        <SourcesExplorer
          reader={reader}
          route={{ view: "sources", id: "gone" }}
          navigate={vi.fn()}
        />,
      ),
    );
    await settle();
    expect(host.querySelector(".admin-split-panel")?.textContent).toContain(
      "Source not found",
    );
  });

  it("steps past a family's fold: Previous and Next only open sources", async () => {
    await render();
    await act(async () => button("Discovered, not connected")!.click());
    await act(async () => button("Gmail, 3 accounts")!.click());
    const links = [...host.querySelectorAll<HTMLElement>("[data-row-link]")];
    expect(links.every((link) => link.matches("a[href]"))).toBe(true);
    const gmail = button("Gmail, 3 accounts")!;
    const first = links.find(
      (link) =>
        gmail.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    )!;
    await act(async () => first.click());
    await act(async () => button("Next")!.click());
    await act(async () => button("Previous")!.click());
    expect(first.getAttribute("aria-current")).toBe("true");
    expect(gmail.getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).toContain(
      `${links.indexOf(first) + 1} of ${links.length}`,
    );
  });

  it("folds a connector's accounts into one row that opens and closes", async () => {
    await render();
    await act(async () => button("Discovered, not connected")!.click());
    const gmail = button("Gmail, 3 accounts")!;
    expect(gmail.getAttribute("aria-expanded")).toBe("false");
    expect(gmail.closest("tr")!.textContent).toContain(
      "Personal, School, Work, 40 found",
    );
    expect(host.querySelector('a[aria-label="Gmail Work"]')).toBeNull();
    await act(async () => gmail.click());
    expect(gmail.getAttribute("aria-expanded")).toBe("true");
    const work = host.querySelector<HTMLAnchorElement>(
      'a[aria-label="Gmail Work"]',
    )!;
    expect(work.getAttribute("href")).toBe("/data/sources?source=gmail-work");
    expect(work.closest(".sources-account")).not.toBeNull();
    await act(async () => gmail.click());
    expect(host.querySelector('a[aria-label="Gmail Work"]')).toBeNull();
    // A discovered source is never drawn as broken.
    expect(host.textContent).not.toContain("Failed");
  });

  it("says a failed read plainly, naming the hop, and offers a retry", async () => {
    for (const [hop, title] of [
      [undefined, "Reader unavailable"],
      ["reader", "Reader unavailable"],
      ["unanswered", "No answer from ap-mini"],
      ["blocked", "Blocked by this browser"],
      ["offline", "Browser offline"],
      ["timeout", "Mini did not respond in time"],
    ] as const) {
      const reader = async () =>
        ({
          state: "unavailable",
          message: "",
          ...(hop ? { hop } : {}),
        }) as const;
      await act(async () => root.render(<Sources reader={reader} />));
      await settle();
      expect(host.textContent).toContain(title);
      expect(button("Try again")).toBeTruthy();
      await act(async () => root.render(<></>));
    }
  });
});
