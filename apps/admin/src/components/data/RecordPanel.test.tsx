// @vitest-environment jsdom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import data from "../../fixtures/data_v1.synthetic.json";
import { DataTable } from "../workspace/Workspace";
import { parseRecord, type DataRecord } from "./data-model";
import { RecordPanel } from "./RecordPanel";
import { recordColumns } from "./RecordsView";

const records = data.records.map((record) => parseRecord(record)!);
const byKind = (kind: string) =>
  records.find((record) => record.kind === kind)!;

function panel(record: DataRecord) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <RecordPanel
      record={record}
      busy={false}
      failure={null}
      onMore={() => {}}
      onClose={() => {}}
    />,
  );
  return host;
}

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
  it("leads with the body as lists, then its facts", () => {
    const host = panel(byKind("browsing_day"));
    expect(host.querySelector("h1")?.textContent).toBe("Browsing, Sep 21");
    const summary = host.querySelector(".data-record-summary")!;
    expect(summary.querySelector("p")?.textContent).toMatch(
      /^Browsing on Sep 21/,
    );
    expect(summary.querySelectorAll("ul li")).toHaveLength(7);
    const facts = host.querySelector('[aria-label="Details"]')!;
    // Source app, device, date and tier.
    expect(facts.querySelector('[data-mark="chrome"]')).not.toBeNull();
    expect(facts.querySelector('[data-mark="ap-pro"]')).not.toBeNull();
    expect(facts.textContent).toContain("Sep 21, 2026");
    expect(facts.textContent).toContain("AccessIntimate");
  });

  it("shows browser visits as app tiles with visit counts", () => {
    const host = panel(byKind("browsing_day"));
    const chips = host.querySelector('[aria-label="Browser visits"]')!;
    expect(
      [...chips.querySelectorAll("li")].map((chip) => chip.textContent),
    ).toEqual(["44 visits", "2 visits", "1 visit"]);
    expect(chips.querySelector('[data-mark="chatgpt-atlas"]')).not.toBeNull();
  });

  it("A-27: never shows raw JSON, ISO times or an owner-named label", () => {
    for (const record of records) {
      const host = panel(record);
      host.querySelectorAll("style, script").forEach((node) => node.remove());
      const text = host.textContent ?? "";
      expect(text, record.kind!).not.toMatch(/[{}]|"\w+":/);
      expect(text, record.kind!).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      for (const dt of host.querySelectorAll("dt"))
        expect(dt.textContent).not.toMatch(/\bAni\b/);
    }
  });

  it("keeps reading caveats outside the optional details disclosure", () => {
    const person = byKind("person");
    const contact = panel({
      ...person,
      raw: {
        ...person.raw,
        source_modified_at: "2026-09-20T09:00:00.000Z",
      },
    });
    const contactDetails = contact.querySelector('[aria-label="Details"]')!;
    expect(contactDetails.textContent).toContain("Modified");
    expect(contactDetails.closest(".astryx-collapsible")).toBeNull();
    const browsing = panel(byKind("browsing_day"));
    const summary = browsing.querySelector('[aria-label="Details"]')!;
    expect(summary.textContent).toContain("Complete");
    expect(summary.closest(".astryx-collapsible")).toBeNull();
    const health = panel(byKind("health_day"));
    expect(
      health.querySelector('[aria-label="Details"]')?.textContent,
    ).toContain("No vitals collected");
    for (const record of records.filter(
      (record) => record.kind === "assertion",
    )) {
      const assertion = panel(record).querySelector('[aria-label="Details"]')!;
      expect(assertion.textContent).toMatch(
        /Authority(?:Direct statement|Agent inference)/,
      );
      expect(assertion.closest(".astryx-collapsible")).toBeNull();
    }
    const record = byKind("browsing_day");
    const withWarnings = panel({
      ...record,
      raw: {
        ...record.raw,
        temporal_status: "stale",
        temporal_warnings: ["Observation predates the current version"],
        current_as_of: "2026-09-20T09:00:00.000Z",
        current_as_of_status: "unverified",
        omitted_fields: ["private_note"],
      },
    });
    const visible = withWarnings.querySelector('[aria-label="Details"]')!;
    for (const label of [
      "Temporal status",
      "Temporal warnings",
      "Current as of",
      "Verification",
      "Omitted from view",
    ])
      expect(visible.textContent).toContain(label);
    expect(visible.closest(".astryx-collapsible")).toBeNull();
    expect(
      withWarnings.querySelector('[aria-label="All details"]')?.textContent,
    ).not.toContain("Temporal warnings");
  });

  it("keeps technical fields collapsed and the history in view", () => {
    const host = panel(byKind("browsing_day"));
    const technical = host.querySelector(".workspace-technical")!;
    expect(technical.textContent).toContain("Technical");
    expect(
      technical.querySelector("[aria-expanded]")?.getAttribute("aria-expanded"),
    ).toBe("false");
    // Its values are short, each with a copy button.
    expect(
      technical.querySelector('[aria-label="Copy source version"]'),
    ).not.toBeNull();
    const history = host.querySelector('[aria-label="Revision history"]')!;
    expect(
      [...history.querySelectorAll(".workspace-history-value")].map(
        (title) => title.textContent,
      ),
    ).toEqual(["Revision 3Current", "Revision 2", "Revision 1"]);
    expect(
      history.querySelectorAll('[aria-label="Copy source version"]'),
    ).toHaveLength(3);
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
        footer={false}
        columns={recordColumns({ href: (row) => `/r/${row.id}`, ...options })}
      />,
    );
    return host;
  }
  const headers = (host: HTMLElement) =>
    [...host.querySelectorAll("thead th")].map((th) => th.textContent);

  it("is one row of aligned columns: record, source and time", () => {
    const host = table();
    expect(headers(host)).toEqual(["Record", "Source", "Occurred"]);
    const row = host
      .querySelector(`a[href="/r/${byKind("browsing_day").id}"]`)!
      .closest("tr")!;
    // The app tile leads, the short title follows, the source has its device.
    expect(
      row.querySelector('.workspace-row-mark [data-mark="chrome"]'),
    ).not.toBeNull();
    expect(row.querySelector(".workspace-row-title")?.textContent).toBe(
      "Browsing, Sep 21",
    );
    const cells = row.querySelectorAll("td");
    expect(cells[1]?.textContent).toContain("Synthetic browsing");
    expect(row.querySelector(".records-row-line")?.textContent).toBe(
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
    const excerpt = host.querySelector(".records-row-line")!;
    expect(excerpt.textContent).toBe(record.excerpt);
    expect(excerpt.closest('[data-compact-only="true"]')).toBeNull();
    expect(host.querySelectorAll(".records-row-line")).toHaveLength(1);
  });

  it("names a state other than the default beside the source", () => {
    const superseded = records.find((row) => row.status === "superseded")!;
    const row = table()
      .querySelector(`a[href="/r/${superseded.id}"]`)!
      .closest("tr")!;
    expect(row.querySelectorAll("td")[1]!.textContent).toContain("Superseded");
  });

  it("shows the time of day alone under a day heading", () => {
    const host = table({ byDay: true });
    expect(headers(host).at(-1)).toBe("Time");
    const time = (kind: string) =>
      host
        .querySelector(`a[href="/r/${byKind(kind).id}"]`)!
        .closest("tr")!
        .querySelector("td:last-child")!.textContent;
    expect(time("message")).toBe("16:58");
    // A day's record has no time of day, and none is made up.
    expect(time("browsing_day")).toBe("");
  });

  it("drops the source beside an open record, or when one source is shown", () => {
    expect(headers(table({ beside: true }))).toEqual(["Record", "Occurred"]);
    expect(headers(table({ hideSource: true }))).toEqual([
      "Record",
      "Occurred",
    ]);
  });
});
