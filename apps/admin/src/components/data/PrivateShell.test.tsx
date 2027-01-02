// @vitest-environment jsdom
import { stubResizeObserver } from "../../../test/support/browser-stubs";
import { tile } from "../workspace/board.fixture";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHidePrivate } from "../../lib/hide-private";
import { PrivateShell } from "./PrivateShell";
import { adminRoute } from "../../lib/admin-routes";
import { readFileSync } from "node:fs";
import {
  PRIVATE_READER_AUDIENCE,
  privateShellFlags,
} from "../../lib/private-reader-credential";
import { clientNavigate } from "../../lib/client-routes";
import { PRIVATE_READER_ROUTES } from "../../lib/private-reader-fetch";
import { createPrivateReaderSession } from "../../lib/private-reader-client";
import { providedSearchEntries } from "../../lib/admin-search-index";
import { PANEL_CREDENTIAL_ENDPOINT } from "../../lib/private-reader-panel";
import dataFixture from "../../fixtures/data_v1.synthetic.json";
import wikiFixture from "../../fixtures/wiki_v1.synthetic.json";
import opsSample from "../../fixtures/ops_v1.sample.json";
import type { DataFixture } from "../../lib/data-fixture-reader";

// Synthetic records only; every request goes through the mocked fetch.
const recordId = "rec-0123456789abcdef0123456789abcdef";
const record = {
  record_id: recordId,
  revision_id: "rev-0123456789abcdef0123456789abcdef",
  title: "Synthetic note",
  body: "Fixture text only.",
  source_id: "synthetic",
  status: "observed",
  tier: "open",
  observed_at: "2026-09-21T08:15:35Z",
  body_offset: 0,
  next_body_offset: null,
};
const envelope = (data: unknown) => ({
  schema: "personal_context_data_v1",
  response_observed_at: "2026-09-21T08:15:35Z",
  data,
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let issued = 0;
function network() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "https://admin.anipotts.com");
    if (url.pathname === "/api/editorial/csrf")
      return json({ csrf: "c".repeat(64) });
    if (url.pathname === "/api/private-reader/credential") {
      issued += 1;
      const now = Math.floor(Date.now() / 1000);
      return json({
        credential: `synthetic.jws.${issued}`,
        tokenType: "Bearer",
        audience: PRIVATE_READER_AUDIENCE,
        scope: ["data:read", "activity:read"],
        issuedAt: now,
        expiresAt: now + 60,
      });
    }
    if (url.pathname === PRIVATE_READER_ROUTES.search)
      return json(envelope({ items: [record], total: 1, next_offset: null }));
    if (url.pathname === `${PRIVATE_READER_ROUTES.record}${recordId}`)
      return json(envelope(record));
    return json({ error: "fixture" }, 404);
  });
}

let root: Root;
let host: HTMLElement;
const settle = async () => {
  for (let i = 0; i < 4; i++)
    await act(async () => {
      for (let j = 0; j < 5; j++) await Promise.resolve();
    });
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  stubResizeObserver();
  window.matchMedia = () =>
    ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
  host = document.createElement("main");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("the overview and Data shell", () => {
  it("draws only the routes it can without a document load", () => {
    const url = (path: string) => new URL(path, "https://admin.invalid");
    const route = (path: string) => adminRoute(url(path));
    expect(route("/")).toEqual({ view: "overview" });
    expect(route("/career")).toEqual({ view: "career" });
    expect(route("/observability/status?entry=job.one")).toEqual({
      view: "status",
      search: "?entry=job.one",
    });
    expect(route("/observability/other")).toBeNull();
    expect(route(`/data/records/${recordId}?kind=contact`)).toEqual({
      view: "records",
      id: recordId,
      kind: "contact",
      source: null,
    });
    expect(route("/data/records/not-an-id")).toBeNull();
    expect(route("/data/sources?view=health")).toEqual({
      view: "sources",
      id: null,
    });
    // Every Data view reads in the browser, so each is drawn in place.
    expect(route("/data/health")).toEqual({ view: "health", day: null });
    expect(route("/wiki?kind=place")).toEqual({
      view: "knowledge",
      id: null,
      kind: "place",
    });
    expect(route("/wiki/ent-robin")).toEqual({
      view: "knowledge",
      id: "ent-robin",
      kind: null,
    });
    expect(route("/content/pages")).toBeNull();
  });

  it("goes from the overview to a record without opening the session again", async () => {
    vi.stubGlobal("fetch", network());
    await act(async () =>
      root.render(<PrivateShell initialPath="/" dataEnabled enabled={false} />),
    );
    await settle();
    expect(issued).toBe(1);
    const open = async (href: string) => {
      await act(async () =>
        host.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!.click(),
      );
      await settle();
    };
    const records = tile(host, "Records");
    expect(records.textContent).toContain("Synthetic note");
    await open("/data/records");
    await open(`/data/records/${recordId}`);
    expect(window.location.pathname).toBe(`/data/records/${recordId}`);
    expect(
      host.querySelector('[aria-label="Synthetic note details"] h1')
        ?.textContent,
    ).toBe("Synthetic note");
    expect(host.textContent).toContain("Fixture text only.");
    expect(document.title).toBe("Records | Admin");
    expect(issued).toBe(1);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});

describe("coming back to the page", () => {
  afterEach(() => {
    act(() => setHidePrivate(false));
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Records, open and read, on a clock the test moves. */
  async function openRecords() {
    vi.useFakeTimers({ toFake: ["Date"] });
    const timers: Array<() => void> = [];
    const fetcher = network();
    vi.stubGlobal("fetch", fetcher);
    const session = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      // A phone stops a page's timers while it is away.
      setTimer: (callback) => timers.push(callback),
      clearTimer: () => {},
    });
    await act(async () =>
      root.render(
        <PrivateShell
          initialPath="/data/records"
          dataEnabled
          enabled={false}
          session={session}
        />,
      ),
    );
    await settle();
    expect(host.textContent).toContain("Synthetic note");
    return { fetcher, session };
  }
  const visible = async (is: boolean) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(!is);
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await settle();
  };

  it("shows the records again on its own, however long it was away", async () => {
    await openRecords();
    await visible(false);
    vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
    await visible(true);
    expect(host.textContent).toContain("Synthetic note");
    expect(host.textContent).not.toMatch(/locked|ended|expired|unlock/i);
    expect(host.querySelector('[aria-label="Lock session"]')).toBeNull();
  });

  it("keeps private words hidden when Hide private is on", async () => {
    const { fetcher } = await openRecords();
    await act(async () => setHidePrivate(true));
    await settle();
    expect(host.textContent).not.toContain("Synthetic note");
    await visible(false);
    vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
    fetcher.mockClear();
    await visible(true);
    const searches = fetcher.mock.calls
      .map(([input]) => new URL(String(input), "https://admin.anipotts.com"))
      .filter((url) => url.pathname === PRIVATE_READER_ROUTES.search);
    expect(searches.length).toBeGreaterThan(0);
    for (const url of searches)
      expect(url.searchParams.get("covered")).toBe("1");
    expect(host.textContent).not.toContain("Synthetic note");
  });
});

describe("Health and Knowledge", () => {
  /** A synthetic panel: each metric's readings by day, oldest first. */
  const metric = (
    label: string,
    points: Array<[string, number]>,
    over: Record<string, unknown> = {},
  ) => ({
    key: label.toLowerCase().replaceAll(" ", "_"),
    label,
    group: "Movement",
    unit: "",
    digits: 0,
    kind: "total",
    icon: "steps",
    detail: false,
    stale: false,
    latest: points.length
      ? { date: points.at(-1)![0], value: points.at(-1)![1] }
      : null,
    points,
    ...over,
  });
  const steps = (...points: Array<[string, number]>) => metric("Steps", points);
  const panelReply = (
    metrics: unknown[],
    over: Record<string, unknown> = {},
  ) => ({
    version: "panel_v1",
    service: "health",
    observed_at: "2026-09-21T17:45:00Z",
    today: "2026-09-21",
    days: 366,
    updated: { at: "2026-09-21T17:40:00Z", stale: false },
    metrics,
    ...over,
  });
  const PANEL_ROUTE = "/v1/panels/health";

  /** The shell's network with a panel reader behind its own issuance. */
  function panelNetwork(reply: unknown, scope: string[] = ["panel:read"]) {
    const base = network();
    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "https://admin.anipotts.com");
      if (url.pathname === PANEL_CREDENTIAL_ENDPOINT) {
        const now = Math.floor(Date.now() / 1000);
        return json({
          credential: "synthetic.panel.jws",
          tokenType: "Bearer",
          audience: PRIVATE_READER_AUDIENCE,
          scope,
          issuedAt: now,
          expiresAt: now + 60,
        });
      }
      if (url.pathname === PANEL_ROUTE) return json(reply);
      void init;
      return base(input);
    });
  }

  const render = async (
    path: string,
    props: Partial<React.ComponentProps<typeof PrivateShell>> = {},
  ) => {
    await act(async () =>
      root.render(
        <PrivateShell
          initialPath={path}
          dataEnabled
          enabled={false}
          {...props}
        />,
      ),
    );
    await settle();
  };

  it("A-2: says a panel is off and makes no request while its flag is off", async () => {
    const fetcher = network();
    vi.stubGlobal("fetch", fetcher);
    await render("/data/health");
    expect(host.querySelector("h1")?.textContent).toBe("Health");
    expect(host.textContent).toContain("Health is off");
    const view = host.querySelector(".panel-view")!.cloneNode(true) as Element;
    view.querySelector(".workspace-clock")?.remove();
    expect(view.textContent).not.toMatch(/\d/);
    expect(host.querySelector("table")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  const panelSessionFor = (fetcher: ReturnType<typeof panelNetwork>) =>
    createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: PANEL_CREDENTIAL_ENDPOINT,
    });
  const openPanel = async (
    metrics: unknown[],
    over?: Record<string, unknown>,
    path = "/data/health",
  ) => {
    const fetcher = panelNetwork(panelReply(metrics, over));
    vi.stubGlobal("fetch", fetcher);
    await render(path, {
      panelsEnabled: true,
      panelSession: panelSessionFor(fetcher),
    });
    return fetcher;
  };
  const dayTable = () =>
    host.querySelector('table[aria-label="Health by day"]')!;
  const readings = () => host.querySelector('table[aria-label="Readings"]')!;
  const tiles = () => [
    ...readings().querySelectorAll("tbody .workspace-row-link"),
  ];

  it("reads Health through its own panel:read credential only", async () => {
    const fetcher = await openPanel([
      steps(["2026-09-19", 5120], ["2026-09-21", 8412]),
    ]);
    const urls = fetcher.mock.calls.map(([input]) => String(input));
    expect(
      urls.some((url) => url.includes("/api/private-reader/credential")),
    ).toBe(false);
    const read = fetcher.mock.calls.find(([input]) =>
      String(input).includes(PANEL_ROUTE),
    )!;
    expect(new URL(String(read[0])).search).toBe("");
    expect((read[1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer synthetic.panel.jws",
    );
    // Every day of the range is a row; a day with nothing says so.
    expect(dayTable().querySelectorAll("tbody tr")).toHaveLength(30);
    expect(dayTable().textContent).toContain("8,412");
    expect(dayTable().textContent).toContain("Nothing arrived");
    expect(host.textContent).toContain("2 of 30 days");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("draws a metric this site has never heard of, by its own words", async () => {
    await openPanel([
      metric("Soil moisture", [["2026-09-21", 41.5]], {
        group: "Garden",
        unit: "%",
        digits: 1,
        kind: "level",
        icon: "no-such-glyph",
      }),
    ]);
    expect(tiles().map((tile) => tile.textContent)).toEqual(["Soil moisture"]);
    expect(host.querySelector(".chart-readout strong")?.textContent).toBe(
      "41.5%",
    );
    expect(readings().textContent).toContain("41.5%");
    expect(dayTable().textContent).toContain("41.5%");
  });

  it("draws a metric only once it has arrived, and names the rest", async () => {
    await openPanel([
      steps(["2026-09-21", 4000]),
      metric("Weight", [["2026-06-01", 150]], { kind: "level" }),
      metric("Active energy", [["2026-09-10", 300]], { stale: true }),
      metric("Sleep", []),
      metric("REM sleep", []),
      metric("Awake", [], { detail: true }),
    ]);
    // Weight stopped arriving: its row stays and says when. So does one the
    // service calls late, though the range still holds its last reading.
    expect(tiles().map((tile) => tile.textContent)).toEqual([
      "Steps",
      "Weight",
      "Active energy",
    ]);
    expect(host.textContent).toContain("Last on Jun 1");
    expect(host.textContent).toContain("Last on Sep 10");
    expect(host.querySelector(".panel-never")?.textContent).toBe(
      "Nothing has ever arrived for sleep or REM sleep.",
    );
  });

  it("says when data last arrived, and that it is late when the service does", async () => {
    await openPanel([steps(["2026-09-21", 4000])]);
    const meta = () => host.querySelector(".panel-meta")!;
    expect(meta().textContent).toContain("Last update");
    expect(meta().querySelector("time")?.getAttribute("datetime")).toContain(
      "2026-09-21T17:40:00",
    );
    expect(meta().querySelector(".panel-late")).toBeNull();
    await act(async () => root.render(null));
    await openPanel([steps(["2026-09-21", 4000])], {
      updated: { at: "2026-09-19T17:40:00Z", stale: true },
    });
    expect(
      meta().querySelector(".panel-late [aria-label='Later than expected']"),
    ).not.toBeNull();
    await act(async () => root.render(null));
    await openPanel([steps(["2026-09-21", 4000])], {
      updated: { at: null, stale: false },
    });
    expect(meta().textContent).toContain("Last updateNot recorded");
  });

  it("draws the chosen reading above the table, a total as bars and a level as a line", async () => {
    await openPanel([
      steps(["2026-09-19", 5120], ["2026-09-20", 7000], ["2026-09-21", 900]),
      metric("Weight", [["2026-09-20", 150]], { kind: "level" }),
    ]);
    const chart = () => host.querySelector(".chart")!;
    const chartFirst = chart().compareDocumentPosition(readings());
    expect(chartFirst & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chart().querySelectorAll(".chart-bar")).toHaveLength(3);
    // Today is still filling up: drawn apart, and left out of the average.
    expect(chart().querySelectorAll('[data-tone="part"]')).toHaveLength(2);
    expect(chart().querySelector(".chart-average")).not.toBeNull();
    expect(chart().querySelector(".chart-readout")!.textContent).toBe(
      "6,060Average day, last 30 days",
    );
    // The slider says one day at a time; its description says the whole.
    const plot = chart().querySelector('[role="slider"]')!;
    expect(
      host.ownerDocument.getElementById(plot.getAttribute("aria-describedby")!)!
        .textContent,
    ).toBe("6,060, Average day, last 30 days");
    await act(async () => (tiles()[1] as HTMLButtonElement).click());
    expect(tiles()[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(chart().querySelector(".chart-bar")).toBeNull();
    expect(chart().querySelector(".chart-dot")).not.toBeNull();
    expect(chart().querySelector(".chart-readout")!.textContent).toContain(
      "Latest, Sep 20",
    );
  });

  it("keeps the average line inside a year's plot", async () => {
    // Today's zero halves the week's bar; the average leaves today out.
    await openPanel([steps(["2026-09-20", 1000], ["2026-09-21", 0])]);
    const year = [...host.querySelectorAll('[role="radio"]')].find(
      (option) => option.textContent === "1 year",
    ) as HTMLButtonElement;
    await act(async () => year.click());
    const line = host.querySelector<HTMLElement>(".chart-average")!;
    const height = parseFloat(line.style.insetBlockEnd);
    expect(height).toBeGreaterThan(50);
    expect(height).toBeLessThanOrEqual(100);
  });

  it("can leave a day that no longer has readings", async () => {
    history.replaceState(null, "", "/data/health?day=2001-01-01");
    await openPanel(
      [steps(["2026-09-21", 4000])],
      undefined,
      "/data/health?day=2001-01-01",
    );
    expect(host.querySelector(".admin-split-panel")?.textContent).toContain(
      "No readings for this day",
    );
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await settle();
    expect(window.location.search).toBe("");
    expect(host.querySelector(".admin-split-panel")).toBeNull();
  });
  it("opens a day in the panel and closes it again", async () => {
    await openPanel([
      steps(["2026-09-21", 4000]),
      metric("Flights climbed", [["2026-09-21", 3]]),
    ]);
    const open =
      dayTable().querySelector<HTMLAnchorElement>("[data-row-link]")!;
    expect(open.getAttribute("href")).toBe("/data/health?day=2026-09-21");
    await act(async () => open.click());
    await settle();
    const panel = host.querySelector(".admin-split-panel")!;
    expect(panel.textContent).toContain("Flights climbed");
    expect(window.location.search).toBe("?day=2026-09-21");
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await settle();
    expect(host.querySelector(".admin-split-panel")).toBeNull();
    history.replaceState(null, "", "/");
  });

  it("keeps the day selected while Hide private replaces the readings", async () => {
    history.replaceState(null, "", "/data/health");
    await openPanel([steps(["2026-09-21", 8412])]);
    const open =
      dayTable().querySelector<HTMLAnchorElement>("[data-row-link]")!;
    await act(async () => open.click());
    await settle();
    try {
      for (const hidden of [true, false]) {
        await act(async () => setHidePrivate(hidden));
        await settle();
        expect(window.location.search).toBe("?day=2026-09-21");
        const day = host.querySelector(".admin-split-panel");
        expect(day).not.toBeNull();
        expect(day!.textContent?.includes("8,412")).toBe(!hidden);
      }
    } finally {
      await act(async () => setHidePrivate(false));
      history.replaceState(null, "", "/");
    }
  });

  it("keeps the layout without a reading while Hide private is on", async () => {
    setHidePrivate(true);
    try {
      await openPanel([steps(["2026-09-21", 8412])]);
      expect(host.innerHTML).not.toContain("8,412");
      expect(tiles()[0]!.textContent).toBe("Steps");
      expect(
        host.querySelector(".chart-readout .workspace-withheld"),
      ).not.toBeNull();
      // One height for every day, and none missing, so no shape shows.
      const bars = [...host.querySelectorAll<HTMLElement>(".chart .chart-bar")];
      expect(bars).toHaveLength(30);
      expect(new Set(bars.map((bar) => bar.style.blockSize)).size).toBe(1);
      expect(
        host.querySelector('[role="slider"]')!.getAttribute("aria-valuetext"),
      ).toMatch(/, hidden$/);
      expect(
        dayTable().querySelectorAll("tbody .workspace-withheld").length,
      ).toBeGreaterThan(28);
    } finally {
      setHidePrivate(false);
    }
  });

  it("reads and names nothing of the wiki while Hide private is on", async () => {
    setHidePrivate(true);
    try {
      const fetcher = network();
      vi.stubGlobal("fetch", fetcher);
      for (const path of ["/wiki", "/wiki/robin-example", "/wiki/ent-1"]) {
        await render(path, { dataEnabled: true, knowledgeEnabled: true });
        expect(host.querySelector(".workspace-still")).not.toBeNull();
        expect(host.querySelector('nav[aria-label="Wiki"]')).not.toBeNull();
        expect(host.innerHTML.toLowerCase()).not.toContain("robin");
      }
      expect(
        fetcher.mock.calls.filter(([input]) => String(input).includes("wiki")),
      ).toEqual([]);
    } finally {
      setHidePrivate(false);
    }
  });

  it("names a feed that is down and keeps the page's shape", async () => {
    const working = panelNetwork(panelReply([]));
    const fetcher = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).includes(PANEL_ROUTE)
          ? json({ error: "reader_unavailable" }, 503)
          : working(input, init),
    );
    vi.stubGlobal("fetch", fetcher);
    await render("/data/health", {
      panelsEnabled: true,
      panelSession: panelSessionFor(
        fetcher as unknown as Parameters<typeof panelSessionFor>[0],
      ),
    });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(
      "Health feed unavailable",
    );
    expect(host.textContent).toContain("Try again");
    expect(
      host.querySelectorAll(".workspace-still .panel-chart-still").length,
    ).toBeGreaterThan(0);
  });

  it("refuses a panel credential that carries any other scope", async () => {
    const fetcher = panelNetwork(panelReply([]), ["data:read"]);
    vi.stubGlobal("fetch", fetcher);
    const panelSession = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: PANEL_CREDENTIAL_ENDPOINT,
    });
    await render("/data/health", { panelsEnabled: true, panelSession });
    expect(
      fetcher.mock.calls.some(([input]) => String(input).includes(PANEL_ROUTE)),
    ).toBe(false);
    expect(panelSession.getState()).toEqual({
      status: "cleared",
      reason: "denied",
    });
    expect(host.textContent).toContain("Access refused");
  });

  it("shows a panel from a newer reply without the field it does not know", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await openPanel([steps(["2026-09-21", 8412])], { mood: "private mood" });
    expect(host.textContent).not.toContain("Unreadable response");
    expect(host.textContent).toContain("8,412");
    expect(host.innerHTML).not.toContain("private mood");
    expect(warn.mock.calls.flat().join()).not.toContain("private mood");
    warn.mockRestore();
  });

  it("rejects a panel reply with a wrong value", async () => {
    await openPanel([metric("Steps", [], { digits: "97" })]);
    expect(host.textContent).toContain("Unreadable response");
    // The page keeps its shape, with no reading in it.
    expect(host.querySelector("tbody tr:not([data-loading-row])")).toBeNull();
    expect(host.textContent).not.toContain("97");
  });

  it.each([
    ["/data/records", "sample"],
    ["/data/health", "sample"],
    ["/wiki", "sample"],
    ["/data/sources", "replay"],
  ] as const)("marks %s as %s for its own payload", async (path, expected) => {
    await render(path, {
      dataFixture: dataFixture as unknown as DataFixture,
      knowledgeEnabled: true,
      fixture: opsSample,
      fixtureOrigin: {
        replay: true,
        capturedAt: "2026-09-22T18:01:39Z",
        payloads: {
          snapshot: "2026-09-22T18:01:39Z",
          events: null,
          sources: "2026-09-22T19:00:00Z",
        },
      },
    });
    expect(
      host.querySelector("[data-fixture]")?.getAttribute("data-fixture"),
    ).toBe(expected);
  });

  it("keeps Sources marked sample when only other payloads are replayed", async () => {
    await render("/data/sources", {
      dataFixture: dataFixture as unknown as DataFixture,
      fixture: opsSample,
      fixtureOrigin: {
        replay: true,
        capturedAt: "2026-09-22T18:01:39Z",
        payloads: { events: null },
      },
    });
    expect(
      host.querySelector("[data-fixture]")?.getAttribute("data-fixture"),
    ).toBe("sample");
  });

  it("hands every page the same reader switches", () => {
    const layout = "../../layouts/AppLayout.astro";
    expect(readFileSync(new URL(layout, import.meta.url), "utf8")).toContain(
      "...privateShellFlags(env),",
    );
    expect(
      privateShellFlags({
        PRIVATE_READER_ENABLED: "true",
        PRIVATE_READER_PANELS_ENABLED: "true",
        PRIVATE_READER_KNOWLEDGE_ENABLED: "true",
      }),
    ).toEqual({
      dataEnabled: true,
      panelsEnabled: true,
      knowledgeEnabled: true,
      careerEnabled: false,
      careerWriteEnabled: false,
      enabled: false,
    });
    // Marking a step done needs the tracker read too.
    const write = {
      PRIVATE_READER_ENABLED: "true",
      PRIVATE_READER_CAREER_WRITE_ENABLED: "true",
    };
    expect(privateShellFlags(write).careerWriteEnabled).toBe(false);
    expect(
      privateShellFlags({ ...write, PRIVATE_READER_CAREER_ENABLED: "true" })
        .careerWriteEnabled,
    ).toBe(true);
    expect(
      privateShellFlags({ PRIVATE_READER_KNOWLEDGE_ENABLED: "true" }),
    ).toMatchObject({ dataEnabled: false, knowledgeEnabled: false });
  });

  it("reads Health after a client navigation from the overview", async () => {
    const fetcher = panelNetwork(panelReply([steps(["2026-09-21", 8412])]));
    vi.stubGlobal("fetch", fetcher);
    const panelSession = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: PANEL_CREDENTIAL_ENDPOINT,
    });
    // Exactly the index page's props, with the panels flag on.
    await render("/", {
      panelSession,
      ...privateShellFlags({
        PRIVATE_READER_ENABLED: "true",
        PRIVATE_READER_PANELS_ENABLED: "true",
      }),
    });
    let handled = false;
    await act(async () => {
      handled = clientNavigate("/data/health");
    });
    await settle();
    expect(handled).toBe(true);
    expect(host.querySelector("h1")?.textContent).toBe("Health");
    expect(host.textContent).not.toContain("Health not connected");
    expect(host.textContent).toContain("8,412");
  });

  it("shows Health on Overview when the records session cannot open", async () => {
    const panels = panelNetwork(panelReply([steps(["2026-09-20", 8412])]));
    const fetcher = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input) === "/api/private-reader/credential"
          ? json({ error: "fixture" }, 503)
          : panels(input, init),
    );
    vi.stubGlobal("fetch", fetcher);
    const panelSession = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: PANEL_CREDENTIAL_ENDPOINT,
    });
    const session = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
    });
    await render("/", { session, panelSession, panelsEnabled: true });
    await settle();
    expect(tile(host, "Records").textContent).toContain("Can’t be reached");
    expect(tile(host, "Health").textContent).toContain("8,412");
  });

  it("keeps a metric's decimals in Overview's daily average", async () => {
    const fetcher = panelNetwork(
      panelReply([
        metric("Distance", [["2026-09-20", 0.4]], { unit: "mi", digits: 1 }),
      ]),
    );
    vi.stubGlobal("fetch", fetcher);
    const panelSession = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: PANEL_CREDENTIAL_ENDPOINT,
    });
    await render("/", { panelSession, panelsEnabled: true });
    await settle();
    expect(tile(host, "Health").textContent).toContain("0.4 mi a day");
  });

  it("A-1: keeps Knowledge to one notice and no request while its flag is off", async () => {
    const fetcher = network();
    vi.stubGlobal("fetch", fetcher);
    await render("/wiki");
    expect(host.querySelector("h1")?.textContent).toBe("Wiki");
    expect(host.textContent).toContain("Wiki is unavailable");
    // No count beside the title: nothing was measured.
    expect(host.querySelector(".workspace-page-header .workspace-count")).toBe(
      null,
    );
    expect(host.textContent).not.toContain("No knowledge cards");
    expect(host.querySelector("table")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("falls back to the record pages while the reader serves no articles", async () => {
    const fetcher = network();
    vi.stubGlobal("fetch", fetcher);
    await render("/wiki", { dataEnabled: true, knowledgeEnabled: true });
    const paths = fetcher.mock.calls.map(
      ([input]) => new URL(String(input), "https://admin.invalid").pathname,
    );
    expect(paths).toContain(PRIVATE_READER_ROUTES.wiki);
    expect(paths).toContain(PRIVATE_READER_ROUTES.entities);
    expect(host.querySelector(".knowledge-list")).not.toBeNull();
  });

  it("opens the encyclopedia when the preview has one", async () => {
    vi.stubGlobal("fetch", network());
    await render("/wiki", {
      dataFixture: { ...dataFixture, wiki: wikiFixture },
    });
    expect(host.querySelector(".wiki h1")).not.toBeNull();
    expect(host.querySelector(".knowledge-list")).toBeNull();
  });

  it("browses the wiki by kind and opens an article with citations", async () => {
    const fetcher = network();
    vi.stubGlobal("fetch", fetcher);
    const knowledge = structuredClone(dataFixture.knowledge);
    knowledge.pages["ent-robin-example"].facts.push({
      label: "summary",
      value: "A distinct summary fact with no matching lead text.",
      record_id: null,
    });
    await render("/wiki", {
      dataFixture: {
        status: {},
        records: [],
        sources: [],
        knowledge,
      },
    });
    expect(host.querySelector(".workspace-count")?.textContent).toBe("8 pages");
    const directory = () => host.querySelector(".knowledge-directory")!;
    expect(directory().textContent).toContain("Robin Example");
    const more = host.querySelector<HTMLButtonElement>(
      '[aria-label="More types: All kinds"]',
    )!;
    await act(async () => more.click());
    const places = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ].find((item) => item.textContent?.trim() === "Places")!;
    await act(async () => places.click());
    await settle();
    expect(window.location.search).toBe("?kind=place");
    expect(directory().querySelectorAll(".knowledge-pages li")).toHaveLength(2);
    window.history.replaceState(null, "", "/wiki");
    await act(async () => window.dispatchEvent(new PopStateEvent("popstate")));
    await settle();
    const robin = host.querySelector<HTMLAnchorElement>(
      'a[href="/wiki/ent-robin-example"]',
    )!;
    await act(async () => robin.click());
    await settle();
    expect(window.location.pathname).toBe("/wiki/ent-robin-example");
    const panel = host.querySelector('article[aria-label="Robin Example"]')!;
    expect(panel.querySelector("h1")?.textContent).toBe("Robin Example");
    const citation =
      panel.querySelector<HTMLAnchorElement>(".knowledge-cite a")!;
    const target = citation.getAttribute("href");
    expect(target).toMatch(/^#wiki-source-\d+$/);
    expect(clientNavigate(target!)).toBe(false);
    expect(panel.querySelector(`${target} > a`)?.getAttribute("href")).toMatch(
      /^\/data\/records\/rec-[0-9a-f]{32}$/,
    );
    expect(panel.textContent).toContain(
      "A distinct summary fact with no matching lead text.",
    );
    expect(panel.textContent).toContain("Timeline");
    expect(panel.textContent).toContain("Coffee at the corner cafe");
    expect(document.activeElement).toBe(panel);
    await act(async () =>
      panel.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(window.location.pathname).toBe("/wiki");
    expect(document.activeElement).toBe(
      host.querySelector(".knowledge-list input"),
    );

    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("Records paging and the split", () => {
  const many = Array.from({ length: 65 }, (_, index) => ({
    record_id: `rec-${String(index).padStart(32, "0")}`,
    revision_id: `rev-${String(index).padStart(32, "0")}`,
    kind: index % 2 ? "note" : "event",
    title: `Synthetic record ${index}`,
    body: "Fixture text only.",
    source_id: "synthetic-notes",
    status: "observed",
    tier: "open",
    observed_at: new Date(Date.UTC(2026, 8, 21, 0, 70 - index)).toISOString(),
  }));
  const fixture = {
    status: { database: { exists: true } },
    records: many,
    sources: [],
  };

  it("loads more rows in place and moves focus to the first new one", async () => {
    await act(async () =>
      root.render(
        <PrivateShell
          initialPath="/data/records"
          dataEnabled
          dataFixture={fixture}
          enabled={false}
        />,
      ),
    );
    await settle();
    const rows = () => host.querySelectorAll("tbody tr[data-record-id]");
    expect(rows()).toHaveLength(60);
    expect(host.querySelector(".workspace-count")?.textContent).toBe(
      "65 records",
    );
    // The listed records are what the palette finds under Data.
    const found = () =>
      providedSearchEntries().filter((row) => row.domain === "data");
    expect(found()).toHaveLength(60);
    expect(found()[0]).toMatchObject({
      label: "Synthetic record 0",
      href: `/data/records/${many[0]!.record_id}`,
    });
    const more = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Load more",
    )!;
    await act(async () => {
      more.focus();
      more.click();
    });
    await settle();
    expect(rows()).toHaveLength(65);
    expect(found()).toHaveLength(65);
    expect(document.activeElement?.textContent).toBe("Synthetic record 60");
    expect(
      [...host.querySelectorAll("button")].some(
        (button) => button.textContent === "Load more",
      ),
    ).toBe(false);
  });

  it("opens a record in the right panel once the window holds both", async () => {
    const original = window.matchMedia;
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...original?.(query),
      matches: query === "(min-width: 1160px)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const id = many[3]!.record_id;
    await act(async () =>
      root.render(
        <PrivateShell
          initialPath={`/data/records/${id}`}
          dataEnabled
          dataFixture={fixture}
          enabled={false}
        />,
      ),
    );
    await settle();
    // The list is read too, and the page keeps its H1; the record is an H2
    // with a close icon.
    expect(host.querySelector("h1")?.textContent).toBe("Records");
    const detail = host.querySelector(
      '[aria-label="Synthetic record 3 details"]',
    )!;
    expect(detail.querySelector("h2")?.textContent).toBe("Synthetic record 3");
    expect(detail.querySelector('[aria-label="Close record"]')).not.toBeNull();
    expect(host.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
    vi.stubGlobal("matchMedia", original);
  });
});
