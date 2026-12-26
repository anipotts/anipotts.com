// @vitest-environment jsdom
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
import {
  PRIVATE_SESSION_IDLE_MS,
  trackPrivateSession,
} from "../../lib/private-session-store";
import { createPrivateReaderSession } from "../../lib/private-reader-client";
import { providedSearchEntries } from "../../lib/admin-search-index";
import { HEALTH_CREDENTIAL_ENDPOINT } from "../../lib/private-reader-health";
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
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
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
    expect(route("/data/health")).toEqual({ view: "health" });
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

  it("opens a record from the overview without opening the session again", async () => {
    vi.stubGlobal("fetch", network());
    await act(async () =>
      root.render(
        <PrivateShell
          initialPath="/"
          content={[]}
          dataEnabled
          enabled={false}
        />,
      ),
    );
    await settle();
    expect(issued).toBe(1);
    const link = host.querySelector<HTMLAnchorElement>(
      `a[href="/data/records/${recordId}"]`,
    )!;
    expect(link.textContent).toBe("Synthetic note");
    // The row leads with the kind tile alone and names its source on line 2.
    const row = link.closest("tr")!;
    expect(row.querySelectorAll(".workspace-kind")).toHaveLength(0);
    expect(row.querySelector('.data-source[title="synthetic"]')).not.toBeNull();
    // Nothing on the overview ends the session; Records and Sources do.
    expect(host.querySelector('[aria-label="Lock session"]')).toBeNull();
    await act(async () => link.click());
    await settle();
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

describe("private session idle rule", () => {
  it("closes after 15 idle minutes and opens again on the next interaction", async () => {
    const timers: Array<{ callback: () => void; ms: number }> = [];
    const fetcher = network();
    const session = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
    });
    const policy = trackPrivateSession(session, {
      setTimer: (callback, ms) => {
        timers.push({ callback, ms });
        return timers.length;
      },
      clearTimer: () => {},
    });
    await session.start();
    expect(session.getState().status).toBe("ready");
    const idle = timers.find((timer) => timer.ms === PRIVATE_SESSION_IDLE_MS)!;
    idle.callback();
    expect(session.getState()).toEqual({ status: "cleared", reason: "logout" });
    expect(policy.idle).toBe(true);
    window.dispatchEvent(new Event("pointerdown"));
    await settle();
    expect(session.getState().status).toBe("ready");
    expect(policy.idle).toBe(false);
  });

  it("stays closed after the owner ends it", async () => {
    const session = createPrivateReaderSession({
      fetch: network() as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
    });
    const policy = trackPrivateSession(session, {
      setTimer: () => 0,
      clearTimer: () => {},
    });
    await session.start();
    policy.endedByOwner = true;
    session.logout();
    window.dispatchEvent(new Event("keydown"));
    await settle();
    expect(session.getState().status).toBe("cleared");
  });
});

describe("Health and Knowledge", () => {
  const HEALTH_FIELDS = [
    "sleep_h",
    "sleep_deep_h",
    "sleep_core_h",
    "sleep_rem_h",
    "sleep_awake_h",
    "steps",
    "distance_mi",
    "flights",
    "active_kcal",
    "walking_speed_mph",
    "resting_hr_bpm",
    "hr_avg_bpm",
    "hr_min_bpm",
    "hr_max_bpm",
    "hrv_avg_ms",
    "spo2_avg_pct",
    "weight_lbs",
    "body_fat_pct",
  ] as const;
  type Field = (typeof HEALTH_FIELDS)[number];
  const healthDay = (
    date: string,
    values: Partial<Record<Field, number>> = {},
  ): Record<string, unknown> => ({
    date,
    ...Object.fromEntries(HEALTH_FIELDS.map((key) => [key, null])),
    ...values,
  });
  /** System's page: the days, newest first, and each reading's newest. */
  const healthReply = (items: Array<Record<string, unknown>>) => {
    const latest: Partial<Record<Field, unknown>> = {};
    for (const item of items)
      for (const key of HEALTH_FIELDS)
        if (item[key] != null)
          latest[key] ??= { date: item.date, value: item[key] };
    return envelope({ items, days: 366, latest });
  };

  /** The shell's network with a health reader behind its own issuance. */
  function healthNetwork(reply: unknown, scope: string[] = ["health:read"]) {
    const base = network();
    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "https://admin.anipotts.com");
      if (url.pathname === HEALTH_CREDENTIAL_ENDPOINT) {
        const now = Math.floor(Date.now() / 1000);
        return json({
          credential: "synthetic.health.jws",
          tokenType: "Bearer",
          audience: PRIVATE_READER_AUDIENCE,
          scope,
          issuedAt: now,
          expiresAt: now + 60,
        });
      }
      if (url.pathname === PRIVATE_READER_ROUTES.health) return json(reply);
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

  it("A-2: explains vitals collection is off and makes no request while its flag is off", async () => {
    const fetcher = network();
    vi.stubGlobal("fetch", fetcher);
    await render("/data/health");
    expect(host.querySelector("h1")?.textContent).toBe("Health");
    expect(host.textContent).toContain("Health is off");
    expect(host.textContent).not.toContain("not connected");
    // Without ops there is no phone sync to show, and never a number.
    expect(host.querySelector(".health-meta")?.textContent).toBe(
      "Last phone syncNot recorded",
    );
    const view = host.querySelector(".health-view")!.cloneNode(true) as Element;
    view.querySelector(".workspace-clock")?.remove();
    expect(view.textContent).not.toMatch(/\d/);
    expect(host.querySelector("table")).toBeNull();
    expect(host.querySelector('[aria-label="Lock session"]')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  describe("the last phone sync (A-38)", () => {
    // health.ingest's success is System's arrival marker: the last push that
    // parsed at least one metric (data/last-arrival.json arrived_at).
    const arrival = (row: Record<string, unknown> | null) => ({
      ...opsSample,
      catalog: opsSample.catalog.map((entry) =>
        entry.id === "health.ingest"
          ? { ...entry, freshness_budget_s: 93_600 }
          : entry,
      ),
      status: opsSample.status.flatMap((entry) =>
        entry.id !== "health.ingest"
          ? [entry]
          : row
            ? [{ ...entry, ...row }]
            : [],
      ),
    });
    const ARRIVED = {
      state: "ok",
      detail: "last push parsed at least one metric",
      last_success_at: "2026-09-21T17:40:00Z",
    };

    it("shows health.ingest's last success, the absolute time on hover", async () => {
      await render("/data/health", {
        fixture: arrival(ARRIVED),
        now: Date.parse(opsSample.generated_at),
      });
      const meta = host.querySelector(".health-meta")!;
      expect(meta.textContent).toContain("Last phone sync20m ago");
      const time = meta.querySelector("time")!;
      expect(time.getAttribute("datetime")).toBe("2026-09-21T17:40:00.000Z");
      expect(time.getAttribute("title")).toMatch(/Sep 21/);
      expect(meta.querySelector(".ops-over")).toBeNull();
      expect(meta.querySelector(".workspace-state")).toBeNull();
    });

    it("judges a time over its budget stale, never current", async () => {
      await render("/data/health", {
        fixture: arrival({
          ...ARRIVED,
          last_success_at: "2026-09-19T18:00:00Z",
        }),
        now: Date.parse(opsSample.generated_at),
      });
      const meta = host.querySelector(".health-meta")!;
      expect(meta.textContent).toContain("Last phone sync2d ago");
      expect(meta.querySelector(".ops-over")?.getAttribute("aria-label")).toBe(
        "Over its 1d 2h budget",
      );
    });

    it.each([
      ["no health.ingest row", null],
      ["no success recorded", { ...ARRIVED, last_success_at: null }],
    ])("reads Not recorded with %s", async (_case, row) => {
      await render("/data/health", {
        fixture: arrival(row),
        now: Date.parse(opsSample.generated_at),
      });
      const meta = host.querySelector(".health-meta")!;
      expect(meta.textContent).toContain("Last phone syncNot recorded");
      expect(meta.querySelector("time")).toBeNull();
    });

    it("reads Not recorded once the sampler stopped", async () => {
      // Five minutes after the snapshot: its last success is last known only.
      await render("/data/health", {
        fixture: arrival(ARRIVED),
        now: Date.parse(opsSample.generated_at) + 5 * 60_000,
      });
      const meta = host.querySelector(".health-meta")!;
      expect(meta.textContent).toContain("Last phone syncNot recorded");
      expect(meta.textContent).not.toContain("ago");
    });
  });

  const healthSessionFor = (fetcher: ReturnType<typeof healthNetwork>) =>
    createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: HEALTH_CREDENTIAL_ENDPOINT,
    });
  const openHealth = async (items: Array<Record<string, unknown>>) => {
    const fetcher = healthNetwork(healthReply(items));
    vi.stubGlobal("fetch", fetcher);
    await render("/data/health", {
      healthEnabled: true,
      healthSession: healthSessionFor(fetcher),
    });
    return fetcher;
  };
  const dayTable = () =>
    host.querySelector('table[aria-label="Health by day"]')!;
  const tiles = () => [...host.querySelectorAll(".health-tile-name")];

  it("reads Health through its own health:read credential only", async () => {
    const fetcher = await openHealth([
      healthDay("2026-09-21", { steps: 8412 }),
      healthDay("2026-09-20"),
      healthDay("2026-09-19", { steps: 5120 }),
    ]);
    const urls = fetcher.mock.calls.map(([input]) => String(input));
    expect(
      urls.some((url) => url.includes("/api/private-reader/credential")),
    ).toBe(false);
    const read = fetcher.mock.calls.find(([input]) =>
      String(input).includes(PRIVATE_READER_ROUTES.health),
    )!;
    expect(new URL(String(read[0])).search).toBe("?days=366");
    expect((read[1]?.headers as Record<string, string>).Authorization).toBe(
      "Bearer synthetic.health.jws",
    );
    // Every day of the range is a row; a day with nothing says so.
    expect(dayTable().querySelectorAll("tbody tr")).toHaveLength(30);
    expect(dayTable().textContent).toContain("8,412");
    expect(dayTable().textContent).toContain("Nothing arrived");
    expect(host.textContent).toContain("2 of 30 days");
    expect(host.querySelector('[aria-label="Lock session"]')).not.toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("draws a reading only once one has arrived, and names the rest", async () => {
    await openHealth([
      healthDay("2026-09-21", { steps: 4000 }),
      healthDay("2026-06-01", { weight_lbs: 150 }),
    ]);
    // Weight stopped arriving: its tile stays and says when.
    expect(tiles().map((tile) => tile.textContent)).toEqual([
      "Steps",
      "Weight",
    ]);
    expect(host.textContent).toContain("Last on Jun 1");
    expect(host.querySelector(".health-never")?.textContent).toMatch(
      /sleep.*heart rate variability.*blood oxygen/,
    );
    expect(dayTable().textContent).not.toContain("Resting heart rate");
  });

  it("opens a day in the panel and closes it again", async () => {
    await openHealth([healthDay("2026-09-21", { steps: 4000, flights: 3 })]);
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

  it("leaves readings out while Hide private is on", async () => {
    setHidePrivate(true);
    try {
      await openHealth([healthDay("2026-09-21", { steps: 8412 })]);
      expect(host.textContent).toContain("Health is hidden");
      expect(host.textContent).not.toContain("8,412");
      expect(host.querySelector("table")).toBeNull();
    } finally {
      setHidePrivate(false);
    }
  });

  it("refuses a health credential that carries any other scope", async () => {
    const fetcher = healthNetwork(healthReply([]), ["data:read"]);
    vi.stubGlobal("fetch", fetcher);
    const healthSession = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: HEALTH_CREDENTIAL_ENDPOINT,
    });
    await render("/data/health", { healthEnabled: true, healthSession });
    expect(
      fetcher.mock.calls.some(([input]) =>
        String(input).includes(PRIVATE_READER_ROUTES.health),
      ),
    ).toBe(false);
    expect(healthSession.getState()).toEqual({
      status: "cleared",
      reason: "denied",
    });
    expect(host.textContent).toContain("Access refused");
  });

  it("shows Health from a newer reply without the field it does not know", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await openHealth([
      { ...healthDay("2026-09-21", { steps: 8412 }), mood: "private mood" },
    ]);
    expect(host.textContent).not.toContain("Unreadable response");
    expect(host.textContent).toContain("8,412");
    expect(host.innerHTML).not.toContain("private mood");
    expect(warn.mock.calls.flat().join()).not.toContain("private mood");
    warn.mockRestore();
  });

  it("rejects a Health reply with a wrong value", async () => {
    await openHealth([{ ...healthDay("2026-09-21"), steps: "97" }]);
    expect(host.textContent).toContain("Unreadable response");
    expect(host.querySelector("table")).toBeNull();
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

  describe("the health.metrics check (A-9)", () => {
    const metrics = (
      row: Record<string, unknown>,
      generatedAt = opsSample.generated_at,
    ) => {
      const ingest = opsSample.catalog.find(
        (entry) => entry.id === "health.ingest",
      )!;
      const status = opsSample.status.find(
        (entry) => entry.id === "health.ingest",
      )!;
      return {
        ...opsSample,
        generated_at: generatedAt,
        catalog: [
          ...opsSample.catalog,
          {
            ...ingest,
            id: "health.metrics",
            name: "health metrics",
            freshness_budget_s: 7200,
          },
        ],
        status: [
          ...opsSample.status,
          { ...status, id: "health.metrics", state: "ok", ...row },
        ],
      };
    };

    it("names each metric a current check says has not arrived", async () => {
      await render("/data/health", {
        dataFixture: dataFixture as unknown as DataFixture,
        fixture: metrics({ detail: "missing:steps" }),
      });
      expect(host.textContent).toContain("Last phone syncNot recorded");
      expect(host.textContent).toContain("Steps not arrived in the last 24h");
      expect(host.textContent).not.toContain("Not checked");
    });

    // A-9: a failing row is a check that ran: its list shows, with the
    // row's state beside it.
    it("A-9: names what a failing check says has not arrived, with its state", async () => {
      await render("/data/health", {
        fixture: metrics({
          state: "failing",
          detail: "missing:steps,distance,flights,active_energy",
        }),
      });
      expect(host.textContent).toContain("Failing");
      expect(host.textContent).toContain("Steps not arrived in the last 24h");
      expect(host.textContent).toContain(
        "Active energy not arrived in the last 24h",
      );
      expect(host.textContent).not.toContain("Not checked");
    });

    it.each([
      ["stale", { state: "stale", detail: "ok" }],
      ["failing ok", { state: "failing", detail: "ok" }],
      ["unknown", { state: "unknown", detail: "ok" }],
      ["asleep", { state: "asleep", detail: "missing:steps" }],
    ])("reads a %s row as Not checked, flag off or on", async (_state, row) => {
      await render("/data/health", { fixture: metrics(row) });
      expect(host.textContent).toContain("Metric arrivalsNot checked");
      expect(host.textContent).not.toContain("not arrived");
      await render("/data/health", {
        dataFixture: dataFixture as unknown as DataFixture,
        fixture: metrics(row),
      });
      expect(host.textContent).toContain("Metric arrivalsNot checked");
      expect(host.textContent).not.toContain("not arrived");
    });

    it("reads a stopped sampler's ok as Not checked", async () => {
      // Read five minutes after the snapshot was generated: the sampler
      // stopped, so its last ok is only last known.
      await render("/data/health", {
        fixture: metrics({ detail: "ok" }),
        now: Date.parse(opsSample.generated_at) + 5 * 60_000,
      });
      expect(host.textContent).toContain("Metric arrivalsNot checked");
    });

    it("says nothing more when every metric arrived", async () => {
      await render("/data/health", { fixture: metrics({ detail: "ok" }) });
      expect(host.querySelector(".health-meta")?.textContent).toBe(
        "Last phone syncNot recorded",
      );
    });
  });

  it("hands every page the same reader switches", () => {
    const layout = "../../layouts/AppLayout.astro";
    expect(readFileSync(new URL(layout, import.meta.url), "utf8")).toContain(
      "...privateShellFlags(env),",
    );
    expect(
      privateShellFlags({
        PRIVATE_READER_ENABLED: "true",
        PRIVATE_READER_HEALTH_ENABLED: "true",
        PRIVATE_READER_KNOWLEDGE_ENABLED: "true",
      }),
    ).toEqual({
      dataEnabled: true,
      healthEnabled: true,
      knowledgeEnabled: true,
      careerEnabled: false,
      enabled: false,
    });
    expect(
      privateShellFlags({ PRIVATE_READER_KNOWLEDGE_ENABLED: "true" }),
    ).toMatchObject({ dataEnabled: false, knowledgeEnabled: false });
  });

  it("reads Health after a client navigation from the overview", async () => {
    const fetcher = healthNetwork(
      healthReply([healthDay("2026-09-21", { steps: 8412 })]),
    );
    vi.stubGlobal("fetch", fetcher);
    const healthSession = createPrivateReaderSession({
      fetch: fetcher as unknown as typeof fetch,
      csrf: async () => "c".repeat(64),
      endpoint: HEALTH_CREDENTIAL_ENDPOINT,
    });
    // Exactly the index page's props, with the Health flags on.
    await render("/", {
      content: [],
      healthSession,
      ...privateShellFlags({
        PRIVATE_READER_ENABLED: "true",
        PRIVATE_READER_HEALTH_ENABLED: "true",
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
    const panel = host.querySelector(
      'article[aria-labelledby="wiki-article-title"]',
    )!;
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
