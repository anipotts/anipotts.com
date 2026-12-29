// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import snapshot from "../../fixtures/ops_v1.sample.json";
import events from "../../fixtures/ops_events_v1.synthetic.json";
import data from "../../fixtures/data_v1.synthetic.json";
import { summarizeLibraries } from "../../lib/overview-inventory";
import { setHidePrivate } from "../../lib/hide-private";
import { AlertsTable } from "../observability/ObservabilityWorkspace";
import { columnWidths } from "../workspace/column-widths.fixture";
import { AdminOverview } from "./AdminOverview";
import { tileText, tile } from "../workspace/board.fixture";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const NOW = Date.parse("2026-09-21T18:00:00Z");
const post = {
  href: "/content/writing/synthetic",
  status: "published",
  collection: "writing",
  updated: { at: "2026-09-20T10:00:00Z", source: "git" as const },
};
const content = (
  records: Parameters<typeof summarizeLibraries>[0] = [post],
  drafts: "ready" | "partial" = "ready",
) => ({
  libraries: summarizeLibraries(records),
  contentInventory: { published: "ready", drafts } as const,
});

const overview = (
  props: Partial<React.ComponentProps<typeof AdminOverview>> = {},
) => (
  <AdminOverview
    content={content()}
    dataEnabled={false}
    enabled={false}
    now={NOW}
    {...props}
  />
);
function render(props?: Partial<React.ComponentProps<typeof AdminOverview>>) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(overview(props));
  return host;
}
async function live(
  props: Partial<React.ComponentProps<typeof AdminOverview>>,
) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(overview(props)));
  for (let i = 0; i < 10; i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return { host, root };
}
afterEach(() => {
  act(() => setHidePrivate(false));
  vi.restoreAllMocks();
});

describe("the board", () => {
  it("starts with the next step, then has one tile for every page", () => {
    const host = render({ fixture: snapshot, eventsFixture: events });
    const cells = [...host.querySelectorAll(".board-cell")];
    expect(cells[0]!.querySelector(".next-step")).not.toBeNull();
    expect(
      cells
        .slice(1)
        .map((cell) => cell.querySelector("a")!.getAttribute("href")),
    ).toEqual([
      "/career",
      "/observability/alerts",
      "/data/records",
      "/data/health",
      "/observability/status",
      "/wiki",
      "/content/writing",
      "/content/projects",
      "/content/pages",
      "/data/sources",
      "/observability/activity",
    ]);
  });

  it("keeps the same boxes whether they are loading, hidden, down or full", async () => {
    const boxes = (host: HTMLElement) =>
      [...host.querySelectorAll<HTMLElement>(".board-cell")].map(
        (cell) => cell.dataset.span ?? "",
      );
    const full = await live({
      dataEnabled: true,
      dataFixture: data as never,
      fixture: snapshot,
      eventsFixture: events,
    });
    const shown = boxes(full.host);
    await act(async () => setHidePrivate(true));
    expect(boxes(full.host)).toEqual(shown);
    act(() => full.root.unmount());
    expect(boxes(render())).toEqual(shown);
    expect(boxes(render({ content: undefined, contentLoading: true }))).toEqual(
      shown,
    );
  });

  it("counts what is open in Alerts, and marks the tile", () => {
    const host = render({ fixture: snapshot, eventsFixture: events });
    expect(tileText(host, "Alerts")).toMatch(/^3 open/);
    expect(tile(host, "Alerts").dataset.tone).toBe("bad");
  });

  it("names a restore that was never proven, so it never reads all clear", () => {
    const value = structuredClone(snapshot) as Record<string, any>;
    for (const row of value.status) Object.assign(row, { state: "ok" });
    value.catalog.push({
      ...value.catalog[1],
      id: "backup.restore-drill",
      name: "restore drill",
      group: "recovery",
      kind: "job",
      freshness_budget_s: null,
      schedule: "monthly",
    });
    value.status.push({
      id: "backup.restore-drill",
      state: "ok",
      detail: "never_run",
      last_success_at: null,
      last_run_at: null,
      last_exit: null,
    });
    const host = render({
      fixture: value,
      eventsFixture: { ...events, items: [] },
    });
    expect(tileText(host, "Alerts")).toBe("None open1 never proven");
    expect(tile(host, "Alerts").dataset.tone).toBeUndefined();
  });

  // A problem the snapshot shows with no opening transition in the events
  // held (older than System's 35 days, or not read yet) still counts.
  it("A-31: counts a snapshot problem with no transition", () => {
    const host = render({
      fixture: snapshot,
      eventsFixture: { ...events, items: [] },
    });
    expect(tileText(host, "Alerts")).toMatch(/^\d+ open/);
  });

  it("says that nothing is connected rather than that all is well", () => {
    const host = render();
    for (const name of ["Alerts", "Status", "Activity", "Records", "Career"])
      expect(tileText(host, name)).toContain("Not connected");
    expect(host.textContent).not.toContain("All clear");
  });

  it("draws problems first among Status's dots and counts what runs", () => {
    const host = render({ fixture: snapshot, eventsFixture: events });
    const tones = [
      ...tile(host, "Status").querySelectorAll<HTMLElement>(
        ".board-dots > span",
      ),
    ].map((each) => each.dataset.tone);
    expect(tones[0]).toBe("bad");
    expect(tones.lastIndexOf("bad")).toBeLessThan(tones.indexOf("good"));
    const running = tones.filter((tone) => tone === "good").length;
    expect(tileText(host, "Status")).toMatch(
      new RegExp(`^${running} of \\d+ running$`),
    );
  });
});

describe("the library tiles", () => {
  it("does not count a sleeping service as running", () => {
    const running = (value: unknown) =>
      Number(
        /(\d+) of/.exec(
          tileText(
            render({ fixture: value, eventsFixture: events }),
            "Status",
          )!,
        )![1],
      );
    const value = structuredClone(snapshot) as Record<string, any>;
    value.status.find((row: any) => row.state === "ok").state = "asleep";
    expect(running(value)).toBe(running(snapshot) - 1);
  });

  it("shows drafts first, else how many are live", () => {
    expect(tileText(render(), "Writing")).toMatch(/^1 postEdited/);
    const draft = { ...post, status: "draft" };
    expect(
      tileText(render({ content: content([post, draft]) }), "Writing"),
    ).toMatch(/^1 draft/);
    expect(
      tileText(
        render({ content: content([{ ...post, changesPending: true }]) }),
        "Writing",
      ),
    ).toBe("1 post1 with changes");
  });

  it("does not pass a partial count of drafts off as whole", () => {
    const host = render({ content: content([post], "partial") });
    expect(tileText(host, "Writing")).toContain("Some drafts didn’t load");
  });

  it("says when content could not be read", () => {
    const host = render({ content: undefined, contentFailed: true });
    expect(tileText(host, "Pages")).toBe("Couldn’t load");
  });
});

describe("the private tiles", () => {
  it("opens the private session without a click and narrates nothing", () => {
    const host = render({ dataEnabled: true });
    expect(host.textContent).not.toMatch(/memory only|credential|session/i);
    expect(tile(host, "Records").getAttribute("aria-busy")).toBe("true");
  });

  it("shows the newest records, a day of one chat as one line", async () => {
    const { host, root } = await live({
      dataEnabled: true,
      dataFixture: data as never,
    });
    const lines = [
      ...tile(host, "Records").querySelectorAll(".board-line > :first-child"),
    ].map((line) => line.textContent);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Casey Example: Synthetic message text/);
    expect(lines[1]).toMatch(/^Jordan Placeholder: /);
    expect(host.textContent).not.toMatch(/\bAni\b/);
    act(() => root.unmount());
  });

  it("takes every private value away while private content is hidden", async () => {
    const { host, root } = await live({
      dataEnabled: true,
      dataFixture: data as never,
    });
    expect(host.textContent).toContain("Casey Example");
    await act(async () => setHidePrivate(true));
    expect(host.textContent).not.toContain("Casey Example");
    expect(tileText(host, "Sources")).not.toMatch(/\d/);
    act(() => root.unmount());
  });

  it("marks synthetic data once", () => {
    const host = render({ dataEnabled: true, dataFixture: data as never });
    expect(host.textContent?.match(/Sample data/g)).toHaveLength(1);
  });
});

it("keeps the Since width when loading settles to a bounded alert", () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <AlertsTable rows={[]} loading now={NOW} />,
  );
  // Astryx's header carries the same column position as the response table.
  const sinceWidth = () => columnWidths(host.querySelector("table")!)[2];
  const loading = sinceWidth();
  host.innerHTML = renderToStaticMarkup(
    <AlertsTable
      now={NOW}
      rows={[
        {
          subject: "pc.inference",
          name: "Inference",
          kind: null,
          host: null,
          runbook: null,
          status: "firing",
          state: "failing",
          peak: "failing",
          since: null,
          startedBefore: "2026-09-20T12:00:00Z",
          resolvedAt: null,
          detail: null,
          incidents: 1,
        },
      ]}
    />,
  );
  expect(sinceWidth()).toBe(loading);
  expect(host.textContent).toContain("Seen");
});
