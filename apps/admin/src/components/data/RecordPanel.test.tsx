// @vitest-environment jsdom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import data from "../../fixtures/data_v1.synthetic.json";
import { DataTable } from "../workspace/Workspace";
import { parseRecord, type DataRecord } from "./data-model";
import { RecordPanel } from "./RecordPanel";
import { infoFacts, openDetails } from "../astryx/test-panel-info";
import { recordColumns } from "./RecordsView";

// The title omits the year only when the sample is from this year.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

const records = data.records.map((record) => parseRecord(record)!);
const byKind = (kind: string) =>
  records.find((record) => record.kind === kind)!;

const page = (record: DataRecord) => (
  <RecordPanel
    record={record}
    busy={false}
    failure={null}
    onMore={() => {}}
    onClose={() => {}}
  />
);
function panel(record: DataRecord) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(page(record));
  return host;
}
const details = (record: DataRecord) => openDetails(page(record));

describe("the record panel", () => {
  it("renders captured messages as literal text and offers the remaining body", () => {
    const body =
      "  subject: exact\n\n- keep the dash\n<script>example</script>  ";
    const host = panel({ ...byKind("message"), body, nextBodyOffset: 64 });
    expect(host.querySelector(".data-record-message")?.textContent).toBe(body);
    expect(host.querySelector("script")).toBeNull();
    expect(host.textContent).toContain("Read more");
  });

  it("distinguishes an empty capture, a decode failure, and a retracted message", () => {
    const message = byKind("message");
    expect(panel({ ...message, body: null }).textContent).toContain(
      "No message text was captured.",
    );
    expect(
      panel({
        ...message,
        body: null,
        metadata: { decoder_status: "unavailable" },
      }).textContent,
    ).toContain("Message text could not be decoded during capture.");
    const retracted = panel({
      ...message,
      kind: "message_retracted",
      body: "Stale fixture body",
      nextBodyOffset: 64,
    });
    expect(retracted.textContent).toContain("This message was retracted.");
    expect(retracted.textContent).not.toContain("Stale fixture body");
    expect(retracted.textContent).not.toContain("Read more");
  });
  it("leads with its date and access, then the body, and keeps other facts behind Details", async () => {
    const host = panel(byKind("browsing_day"));
    expect(host.querySelector("h1")?.textContent).toBe("Browsing, Sep 21");
    const summary = host.querySelector(".data-record-summary")!;
    expect(summary.querySelector("p")?.textContent).toMatch(
      /^Browsing on Sep 21/,
    );
    expect(summary.querySelectorAll("ul li")).toHaveLength(7);
    expect(host.querySelector(".workspace-record-subline")?.textContent).toBe(
      "Sep 21, 2026Intimate",
    );
    // Nothing follows what the record says: a whole day is no caveat.
    expect(host.querySelector("dl")).toBeNull();
    expect(host.textContent).not.toContain("Revision");
    // Source app, device, date and access.
    const list = await details(byKind("browsing_day"));
    expect(list.querySelector('[data-mark="chrome"]')).not.toBeNull();
    expect(list.querySelector('[data-mark="ap-pro"]')).not.toBeNull();
    expect(infoFacts(list)).toMatchObject({
      Date: "Sep 21, 2026",
      Access: "Intimate",
      Day: "Complete",
    });
  });

  it("shows browser visits as app tiles with visit counts", async () => {
    const host = await details(byKind("browsing_day"));
    const chips = host.querySelector('[aria-label="Browser visits"]')!;
    expect(
      [...chips.querySelectorAll("li")].map((chip) => chip.textContent),
    ).toEqual(["44 visits", "2 visits", "1 visit"]);
    expect(chips.querySelector('[data-mark="chatgpt-atlas"]')).not.toBeNull();
  });

  it("A-27: never shows raw JSON, ISO times or an owner-named label", async () => {
    for (const record of records) {
      const host = panel(record);
      host.append(await details(record));
      host.querySelectorAll("style, script").forEach((node) => node.remove());
      const text = host.textContent ?? "";
      expect(text, record.kind!).not.toMatch(/[{}]|"\w+":/);
      expect(text, record.kind!).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      for (const dt of host.querySelectorAll("dt"))
        expect(dt.textContent).not.toMatch(/\bAni\b/);
    }
  });

  it("keeps reading caveats in the panel, not behind Details", async () => {
    const caveats = (record: DataRecord) =>
      panel(record).querySelector('[aria-label="How to read it"]')
        ?.textContent ?? "";
    expect(caveats(byKind("health_day"))).toContain("No vitals collected");
    for (const record of records.filter(({ kind }) => kind === "assertion"))
      expect(caveats(record)).toMatch(
        /Authority(?:Direct statement|Agent inference)/,
      );
    const day = byKind("browsing_day");
    const doubtful = {
      ...day,
      raw: {
        ...day.raw,
        source_modified_at: "2026-09-20T09:00:00.000Z",
        temporal_status: "stale",
        temporal_warnings: ["Observation predates the current version"],
        current_as_of: "2026-09-20T09:00:00.000Z",
        current_as_of_status: "unverified",
        omitted_fields: ["private_note"],
      },
    };
    const list = infoFacts(await details(doubtful));
    // When it changed is a fact like any other.
    expect(list).toHaveProperty("Modified");
    for (const label of [
      "Temporal status",
      "Temporal warnings",
      "Current as of",
      "Verification",
      "Omitted from view",
    ]) {
      expect(caveats(doubtful)).toContain(label);
      expect(list).not.toHaveProperty(label);
    }
  });

  it("lists the ids to copy and the earlier versions behind Details", async () => {
    const list = await details(byKind("browsing_day"));
    expect(list.querySelector('[aria-label="Copy record ID"]')).not.toBeNull();
    const history = list.querySelector('[aria-label="Revision history"]')!;
    expect(
      [...history.querySelectorAll(".workspace-history-value")].map(
        (title) => title.textContent,
      ),
    ).toEqual(["Revision 3Current", "Revision 2", "Revision 1"]);
    // Each version is said once, in the history.
    expect(
      list.querySelectorAll('[aria-label="Copy source version"]'),
    ).toHaveLength(3);
    // A record's only version is one row, with no history to read.
    const one = byKind("browsing_day");
    const single = await details({
      ...one,
      revisions: one.revisions.slice(0, 1),
    });
    expect(single.querySelector('[aria-label="Revision history"]')).toBeNull();
    expect(
      single.querySelectorAll('[aria-label="Copy source version"]'),
    ).toHaveLength(1);
  });
});

describe("record rows", () => {
  function table(options: Partial<Parameters<typeof recordColumns>[0]> = {}) {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <DataTable
        rows={records}
        rowKey="id"
        label="Records"
        noun={["record", "records"]}
        columns={recordColumns({ href: (row) => `/r/${row.id}`, ...options })}
      />,
    );
    return host;
  }
  const headers = (host: HTMLElement) =>
    [...host.querySelectorAll("thead th")].map((th) => th.textContent);

  it("is one line: record, what it says and time", () => {
    const host = table();
    expect(headers(host)).toEqual(["Record", "What it says", "Time"]);
    const row = host
      .querySelector(`a[href="/r/${byKind("browsing_day").id}"]`)!
      .closest("tr")!;
    // The app tile leads and names its source, the short title follows.
    expect(
      row.querySelector('.workspace-row-mark [data-mark="chrome"]'),
    ).not.toBeNull();
    expect(row.querySelector(".workspace-row-title")?.textContent).toBe(
      "Browsing, Sep 21",
    );
    expect(row.querySelector("td")!.innerHTML).toContain("Synthetic browsing");
    expect(row.querySelectorAll("td")[1]!.textContent).toBe(
      "47 visits on github.com, example.org, docs.example.com, wikipedia.org",
    );
  });

  it("dates each row by when it occurred, the key the reader sorts by (A-28)", () => {
    const host = table();
    const time = (record: DataRecord) =>
      host
        .querySelector(`a[href="/r/${record.id}"]`)!
        .closest("tr")!
        .querySelector("td:last-child time")!;
    // A day, a month and a year read at their own precision.
    const month = records.find((row) => row.datePrecision === "month")!;
    expect(time(month).textContent).toMatch(/^[A-Z][a-z]{2} \d{4}$/);
    expect(time(month).getAttribute("title")).toMatch(/^Occurred: /);
    const year = records.find((row) => row.occurredAt === "2025")!;
    expect(time(year).textContent).toBe("2025");
    // A record System holds no occurred date for shows its observed time,
    // where System's order puts it, muted and named as observed.
    const undated = records.find((row) => !row.occurredAt)!;
    expect(time(undated).hasAttribute("data-observed")).toBe(true);
    expect(time(undated).getAttribute("title")).toMatch(
      /^Observed: .*No occurred date$/,
    );
  });

  it("shows a search's excerpt as the row's line", () => {
    const record = { ...records[0]!, excerpt: "Unique synthetic excerpt" };
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <DataTable
        rows={[record]}
        rowKey="id"
        label="Records"
        noun={["record", "records"]}
        columns={recordColumns({ href: (row) => `/r/${row.id}` })}
      />,
    );
    const excerpt = host.querySelector("td:nth-child(2) .records-row-line")!;
    expect(excerpt.textContent).toBe(record.excerpt);
    expect(excerpt.closest('[data-compact-only="true"]')).toBeNull();
  });

  it("names a state other than the default beside the title", () => {
    const superseded = records.find((row) => row.status === "superseded")!;
    const row = table()
      .querySelector(`a[href="/r/${superseded.id}"]`)!
      .closest("tr")!;
    expect(row.querySelectorAll("td")[0]!.textContent).toContain("Superseded");
  });

  it("shows the time of day alone under a day heading", () => {
    const host = table({ byDay: true });
    expect(headers(host).at(-1)).toBe("Time");
    const time = (kind: string) =>
      host
        .querySelector(`a[href="/r/${byKind(kind).id}"]`)!
        .closest("tr")!
        .querySelector("td:last-child")!.textContent;
    expect(time("message")).toBe("4:58 PM");
    // A day's record has no time of day, and none is made up.
    expect(time("browsing_day")).toBe("");
  });
});
