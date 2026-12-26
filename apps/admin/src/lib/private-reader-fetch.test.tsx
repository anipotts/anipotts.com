// @vitest-environment jsdom
import React, { act } from "react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PRIVATE_READER_BOUNDS,
  PRIVATE_READER_ORIGIN,
  PRIVATE_READER_ROUTES,
  PrivateReaderError,
  createPrivateDataReader,
  exactScope,
  privateReaderPath,
  readerFetch,
  readerGet,
  type BearerSource,
} from "./private-reader-fetch";
import type { PrivateReaderSession } from "./private-reader-client";
let createPrivateReaderSession: typeof import("./private-reader-client").createPrivateReaderSession;
import { PRIVATE_READER_AUDIENCE } from "./private-reader-credential";
let PrivateShell: typeof import("../components/data/PrivateShell").PrivateShell;
let RecordPanel: typeof import("../components/data/RecordPanel").RecordPanel;
import { parseRecord } from "../components/data/data-model";

// Synthetic fixtures only, shaped like the System adapter examples in the
// 2026-09-20 consolidation handoff. No reader network call is made: every
// request goes through the mocked fetch below.
const observed = "2026-09-21T08:15:35.829503Z";
const recordId = "rec-7204535d4b0280d748874808eb116f04";
const envelope = (data: unknown) => ({
  schema: "personal_context_data_v1",
  response_observed_at: observed,
  data,
});
const fixtureRecord = {
  record_id: recordId,
  revision_id: "rev-00b6c908ed927215220db4d0acff25d7",
  title: "Synthetic note",
  body: "Fixture text only.",
  source_id: "synthetic",
  status: "observed",
  tier: "open",
  observed_at: "2026-09-21T08:15:35.826796Z",
  provenance: { extractor: "test", source_uri: "fixture://one" },
  body_offset: 0,
  next_body_offset: null,
  history_limit: 100,
  revisions: [
    {
      revision_id: "rev-00b6c908ed927215220db4d0acff25d7",
      source_version: "v2",
      observed_at: "2026-09-21T08:15:35.826796Z",
      source_modified_at: null,
    },
    {
      revision_id: "rev-11111111111111111111111111111111",
      source_version: "v1",
      observed_at: "2026-09-20T08:00:00.000000Z",
      source_modified_at: null,
    },
  ],
};
const fixtures: Record<string, unknown> = {
  [PRIVATE_READER_ROUTES.status]: envelope({
    database: { exists: true, writer: false, principal: "owner" },
    counts: { records: 1, revisions: 2, sources: 1, changes: 1 },
    last_change_at: observed,
  }),
  [PRIVATE_READER_ROUTES.search]: envelope({
    items: [fixtureRecord],
    total: 1,
    next_offset: null,
  }),
  [`${PRIVATE_READER_ROUTES.record}${recordId}`]: envelope(fixtureRecord),
  [PRIVATE_READER_ROUTES.sources]: envelope({
    items: [
      {
        source_id: "second-source",
        first_observed_at: "2026-09-20T08:00:00Z",
        last_observed_at: observed,
        record_count: 1,
        revision_count: 2,
      },
    ],
    total: 1,
    next_offset: null,
  }),
  [PRIVATE_READER_ROUTES.activity]: {
    schema: "personal_context_observability_v1",
    response_observed_at: observed,
    data: { items: [], next_cursor: 0 },
  },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let issued = 0;
function credential(seconds = 60) {
  issued += 1;
  const now = Math.floor(Date.now() / 1000);
  return {
    credential: `synthetic.jws.${issued}`,
    tokenType: "Bearer",
    audience: PRIVATE_READER_AUDIENCE,
    scope: ["data:read", "activity:read"],
    issuedAt: now,
    expiresAt: now + seconds,
  };
}

type Route = (url: URL, init: RequestInit) => Response | Promise<Response>;
/** Routes issuance and reader calls; records every reader request. */
function network(reader: Route = (url) => json(fixtures[url.pathname])) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "https://admin.anipotts.com");
      if (url.pathname === "/api/private-reader/credential")
        return json(credential());
      calls.push({ url, init: init ?? {} });
      return reader(url, init ?? {});
    },
  );
  return { fetcher: fetcher as unknown as typeof fetch, calls, spy: fetcher };
}

function makeSession(
  fetcher: typeof fetch,
  extra: Partial<Parameters<typeof createPrivateReaderSession>[0]> = {},
) {
  return createPrivateReaderSession({
    fetch: fetcher,
    csrf: async () => "c".repeat(64),
    ...extra,
  });
}

let root: Root;
let container: HTMLElement;
beforeEach(async () => {
  vi.resetModules();
  ({ createPrivateReaderSession } = await import("./private-reader-client"));
  ({ PrivateShell } = await import("../components/data/PrivateShell"));
  ({ RecordPanel } = await import("../components/data/RecordPanel"));
  issued = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
    media: "",
    onchange: null,
  });
  container = document.createElement("main");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function click(label: string) {
  const button = [...container.querySelectorAll<HTMLElement>("button, a")].find(
    (button) =>
      button.textContent?.trim().startsWith(label) ||
      button.getAttribute("aria-label") === label,
  );
  expect(button, `button ${label}`).toBeTruthy();
  await act(async () => button!.click());
}
/** history.back() lands on a later task; wait for the popstate it fires. */
async function popped(path: string) {
  for (let i = 0; i < 50 && window.location.pathname !== path; i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  await settle();
}
async function search(value: string) {
  await act(async () => {
    const input = container.querySelector("input")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // The search is live; Enter runs it without waiting for typing to rest.
  await act(async () => {
    container
      .querySelector("input")!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
  });
}
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

describe("private reader contract", () => {
  it("targets the verifier audience", () => {
    expect(PRIVATE_READER_ORIGIN).toBe(PRIVATE_READER_AUDIENCE);
  });

  it("maps reads onto the proposed v1 routes with bounded params", () => {
    expect(privateReaderPath({ method: "status" })).toBe("/v1/data/status");
    // Sources reads the whole catalog, so it asks for the largest page.
    expect(privateReaderPath({ method: "sources" })).toBe(
      "/v1/data/sources?limit=200&offset=0",
    );
    expect(
      privateReaderPath({ method: "search", q: "Fixture", offset: 30 }),
    ).toBe("/v1/data/search?q=Fixture&limit=30&offset=30");
    expect(
      privateReaderPath({
        method: "search",
        q: "",
        source: "fixture:notes",
        limit: 5,
      }),
    ).toBe("/v1/data/search?q=&limit=5&offset=0&source=fixture%3Anotes");
    expect(privateReaderPath({ method: "get", id: recordId })).toBe(
      `/v1/data/records/${recordId}?body_offset=0&body_limit=32000`,
    );
    expect(privateReaderPath({ method: "conversation", id: recordId })).toBe(
      `/v1/data/records/${recordId}/conversation`,
    );
    expect(() =>
      privateReaderPath({ method: "conversation", id: "../status" }),
    ).toThrow();
    expect(privateReaderPath({ method: "activity", after: 7 })).toBe(
      "/v1/observability/activity?after=7&limit=100",
    );
    expect(() => privateReaderPath({ method: "timeline" })).toThrow();
    expect(() => privateReaderPath({ method: "preview", q: "x" })).toThrow();
    expect(() => privateReaderPath({ method: "get", id: "../x" })).toThrow();
  });

  it("sends exactly one bearer header, cors, no credentials, no-store", async () => {
    const { fetcher, calls } = network();
    const session = makeSession(fetcher);
    await session.start();
    await readerFetch(session, "/v1/data/status", { fetch: fetcher });
    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url.href).toBe(`${PRIVATE_READER_ORIGIN}/v1/data/status`);
    expect(init.method).toBe("GET");
    expect(init.mode).toBe("cors");
    expect(init.credentials).toBe("omit");
    expect(init.cache).toBe("no-store");
    expect(init.redirect).toBe("error");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.body).toBeUndefined();
    // Origin is supplied by the browser. Nothing else is ever attached.
    expect(Object.keys(init.headers as Record<string, string>)).toEqual([
      "Authorization",
    ]);
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer synthetic.jws.1",
    );
    const headers = new Headers(init.headers);
    for (const name of [
      "origin",
      "cookie",
      "x-editorial-csrf",
      "tailscale-user-login",
      "x-device",
      "x-principal",
      "x-scope",
    ])
      expect(headers.has(name)).toBe(false);
    session.logout();
  });

  it("refuses paths outside the reader routes without a request", async () => {
    const { fetcher, calls } = network();
    const session = makeSession(fetcher);
    await session.start();
    for (const path of [
      "//evil.example/v1/data/status",
      "https://evil.example/v1/data/status",
      "/api/status",
      "/v1/data/statusx",
      "/v1/data/records/",
      "/v1/data/records/a/b",
    ])
      await expect(
        readerFetch(session, path, { fetch: fetcher }),
      ).rejects.toMatchObject({ failure: "malformed" });
    expect(calls).toHaveLength(0);
    session.logout();
  });

  it("renews once on 401 and retries with the new bearer", async () => {
    const { fetcher, calls, spy } = network((url, init) =>
      (init.headers as Record<string, string>).Authorization ===
      "Bearer synthetic.jws.1"
        ? json({ error: "unauthorized" }, 401)
        : json(fixtures[url.pathname]),
    );
    const session = makeSession(fetcher);
    await session.start();
    const body = await readerFetch(session, "/v1/data/status", {
      fetch: fetcher,
    });
    expect(body).toEqual(fixtures[PRIVATE_READER_ROUTES.status]);
    expect(
      calls.map((call) => new Headers(call.init.headers).get("authorization")),
    ).toEqual(["Bearer synthetic.jws.1", "Bearer synthetic.jws.2"]);
    // start + one renewal
    expect(
      spy.mock.calls.filter(([input]) =>
        String(input).includes("/api/private-reader/credential"),
      ),
    ).toHaveLength(2);
    expect(session.getState().status).toBe("ready");
    session.logout();
  });

  it("clears the session after a second 401 and never renews twice", async () => {
    const { fetcher, calls, spy } = network(() =>
      json({ error: "unauthorized" }, 401),
    );
    const session = makeSession(fetcher);
    await session.start();
    await expect(
      readerFetch(session, "/v1/data/status", { fetch: fetcher }),
    ).rejects.toMatchObject({ status: 401, failure: "unauthorized" });
    expect(calls).toHaveLength(2);
    expect(
      spy.mock.calls.filter(([input]) =>
        String(input).includes("/api/private-reader/credential"),
      ),
    ).toHaveLength(2);
    expect(session.getState()).toEqual({ status: "cleared", reason: "denied" });
    expect(session.bearer()).toBeNull();
  });

  it("shares one renewal across parallel 401s", async () => {
    const { fetcher, spy } = network((url, init) =>
      (init.headers as Record<string, string>).Authorization ===
      "Bearer synthetic.jws.1"
        ? json({ error: "unauthorized" }, 401)
        : json(fixtures[url.pathname]),
    );
    const session = makeSession(fetcher);
    await session.start();
    await Promise.all([
      readerFetch(session, "/v1/data/status", { fetch: fetcher }),
      readerFetch(session, "/v1/data/status", { fetch: fetcher }),
    ]);
    expect(
      spy.mock.calls.filter(([input]) =>
        String(input).includes("/api/private-reader/credential"),
      ),
    ).toHaveLength(2);
    expect(session.getState().status).toBe("ready");
    session.logout();
  });

  it("discards a reply that lands after logout", async () => {
    let release: (response: Response) => void = () => {};
    const { fetcher } = network(
      () => new Promise<Response>((resolve) => (release = resolve)),
    );
    const session = makeSession(fetcher);
    await session.start();
    const pending = readerFetch(session, "/v1/data/status", {
      fetch: fetcher,
    });
    session.logout();
    release(json(fixtures[PRIVATE_READER_ROUTES.status]));
    await expect(pending).rejects.toMatchObject({ failure: "expired" });
  });

  it("maps verifier statuses onto Data read states", async () => {
    const cases: [
      number,
      string,
      Parameters<ReturnType<typeof createPrivateDataReader>>[0],
    ][] = [
      [400, "invalid", { method: "status" }],
      [403, "denied", { method: "status" }],
      [404, "not_found", { method: "get", id: recordId }],
      [405, "unavailable", { method: "status" }],
      [503, "unavailable", { method: "status" }],
    ];
    for (const [status, state, request] of cases) {
      const { fetcher } = network(() =>
        json({ error: "personal_context_unavailable" }, status),
      );
      const session = makeSession(fetcher);
      await session.start();
      const result = await createPrivateDataReader(session, {
        fetch: fetcher,
      })(request);
      expect(result.state, `HTTP ${status}`).toBe(state);
      // Provider error bodies never reach the UI message.
      expect(JSON.stringify(result)).not.toContain("personal_context");
      session.logout();
    }
  });

  it("exposes typed failures", () => {
    expect(new PrivateReaderError(403).failure).toBe("forbidden");
    expect(new PrivateReaderError(405).failure).toBe("method_not_allowed");
    expect(new PrivateReaderError(500).failure).toBe("unavailable");
  });
});

describe("System reader bounds", () => {
  const search = (q: string, extra: Record<string, unknown> = {}) =>
    ({ method: "search", q, ...extra }) as Parameters<
      typeof privateReaderPath
    >[0];

  it("always sends q, including an empty one, and caps it at 2048", () => {
    expect(privateReaderPath(search(""))).toBe(
      "/v1/data/search?q=&limit=30&offset=0",
    );
    expect(privateReaderPath(search("x".repeat(2048)))).toContain(
      `q=${"x".repeat(2048)}`,
    );
    expect(() => privateReaderPath(search("x".repeat(2049)))).toThrow();
    expect(() =>
      privateReaderPath({ method: "search" } as unknown as Parameters<
        typeof privateReaderPath
      >[0]),
    ).toThrow();
  });

  it("validates kind against [A-Za-z0-9_.-]{1,80}", () => {
    for (const kind of ["person", "a.b_c-1", "x".repeat(80)])
      expect(privateReaderPath(search("", { kind }))).toContain(
        `&kind=${kind}`,
      );
    for (const kind of ["", "bad kind", "a/b", "x".repeat(81), "caf\u00e9"])
      expect(
        () => privateReaderPath(search("", { kind })),
        JSON.stringify(kind),
      ).toThrow();
  });

  it("refuses record ids outside rec-[0-9a-f]{32} before any request", async () => {
    for (const id of [
      "rec-" + "A".repeat(32),
      "rec-" + "0".repeat(31),
      "rec-" + "0".repeat(33),
      "record-" + "0".repeat(32),
      "rec_fixture",
      "../" + recordId,
    ])
      expect(() => privateReaderPath({ method: "get", id }), id).toThrow();
    const { fetcher, calls } = network();
    const session = makeSession(fetcher);
    await session.start();
    const reader = createPrivateDataReader(session, { fetch: fetcher });
    const result = await reader({ method: "get", id: "rec-fixture" });
    expect(result.state).toBe("invalid");
    await expect(
      readerFetch(
        session,
        "/v1/data/records/rec-xyz?body_offset=0&body_limit=32000",
        {
          fetch: fetcher,
        },
      ),
    ).rejects.toMatchObject({ failure: "malformed" });
    expect(calls).toHaveLength(0);
    session.logout();
  });

  it("keeps body_limit at 32000 and bounds body_offset", () => {
    expect(privateReaderPath({ method: "get", id: recordId })).toContain(
      "body_limit=32000",
    );
    expect(
      privateReaderPath({ method: "get", id: recordId, body_offset: 16777216 }),
    ).toContain("body_offset=16777216");
    for (const body_offset of [-1, 16777217, 1.5])
      expect(() =>
        privateReaderPath({ method: "get", id: recordId, body_offset }),
      ).toThrow();
  });

  it("uses limits inside data 1-200 and activity 1-500", () => {
    expect(PRIVATE_READER_BOUNDS.dataLimit).toEqual({ min: 1, max: 200 });
    expect(PRIVATE_READER_BOUNDS.activityLimit).toEqual({ min: 1, max: 500 });
    for (const request of [
      { method: "sources" },
      { method: "search", q: "" },
    ] as const) {
      const limit = Number(
        new URLSearchParams(privateReaderPath(request).split("?")[1]).get(
          "limit",
        ),
      );
      expect(limit).toBeGreaterThanOrEqual(1);
      expect(limit).toBeLessThanOrEqual(200);
    }
    const activity = Number(
      new URLSearchParams(
        privateReaderPath({ method: "activity" }).split("?")[1],
      ).get("limit"),
    );
    expect(activity).toBeGreaterThanOrEqual(1);
    expect(activity).toBeLessThanOrEqual(500);
    expect(() =>
      privateReaderPath({ method: "sources", offset: 10_000_001 }),
    ).toThrow();
  });

  it("sends only the documented params for each route", () => {
    const expected: [Parameters<typeof privateReaderPath>[0], string[]][] = [
      [{ method: "status" }, []],
      [{ method: "sources" }, ["limit", "offset"]],
      [{ method: "search", q: "" }, ["q", "limit", "offset"]],
      [
        { method: "search", q: "", kind: "contact" },
        ["q", "limit", "offset", "kind"],
      ],
      [{ method: "get", id: recordId }, ["body_offset", "body_limit"]],
      [{ method: "activity" }, ["after", "limit"]],
    ];
    for (const [request, keys] of expected) {
      const query = privateReaderPath(request).split("?")[1] ?? "";
      expect([...new URLSearchParams(query).keys()]).toEqual(keys);
    }
  });

  it("refuses unknown, duplicate or missing params at the fetch boundary", async () => {
    const { fetcher, calls } = network();
    const session = makeSession(fetcher);
    await session.start();
    for (const path of [
      "/v1/data/status?x=1",
      "/v1/data/sources?limit=30&offset=0&principal=owner",
      "/v1/data/sources?limit=30&limit=31&offset=0",
      "/v1/data/search?limit=30&offset=0",
      "/v1/data/search?q=&limit=30&offset=0&scope=data:read",
      "/v1/data/search?q=&limit=30&offset=0&source=bad%2Fvalue",
      `/v1/data/records/${recordId}?body_offset=0`,
      "/v1/observability/activity?after=0&limit=100&device=pro",
      "/v1/data/status#x",
    ])
      await expect(
        readerFetch(session, path, { fetch: fetcher }),
        path,
      ).rejects.toMatchObject({ failure: "malformed" });
    expect(calls).toHaveLength(0);
    await readerFetch(session, "/v1/data/search?q=&limit=30&offset=0", {
      fetch: fetcher,
    });
    expect(calls).toHaveLength(1);
    session.logout();
  });
});

describe("one reader transport", () => {
  const { opsSnapshot, opsEvents } = PRIVATE_READER_ROUTES;

  it("raw mode returns the 200 or 304 Response; json mode fails a 304", async () => {
    const { fetcher, calls } = network((_url, init) =>
      new Headers(init.headers).has("if-none-match")
        ? new Response(null, { status: 304 })
        : json({ fresh: true }),
    );
    const session = makeSession(fetcher);
    await session.start();
    const fresh = await readerGet(session, opsSnapshot, "raw", {
      fetch: fetcher,
    });
    expect(fresh.status).toBe(200);
    expect(await fresh.json()).toEqual({ fresh: true });
    const same = await readerGet(session, opsSnapshot, "raw", {
      fetch: fetcher,
      headers: { "If-None-Match": '"v1"' },
    });
    expect(same.status).toBe(304);
    // The bearer goes first; the caller's header follows it.
    expect(calls[1]!.init.headers).toEqual({
      Authorization: "Bearer synthetic.jws.1",
      "If-None-Match": '"v1"',
    });
    expect(Object.keys(calls[1]!.init.headers as object)).toEqual([
      "Authorization",
      "If-None-Match",
    ]);
    await expect(
      readerGet(session, "/v1/data/status", "json", {
        fetch: fetcher,
        headers: { "If-None-Match": '"v1"' },
      }),
    ).rejects.toMatchObject({ status: 304, failure: "unavailable" });
    session.logout();
  });

  it("raw mode throws any other status, after one renewal on 401", async () => {
    const statuses = [401, 503];
    const { fetcher, calls } = network(
      () => new Response(null, { status: statuses.shift() }),
    );
    const session = makeSession(fetcher);
    await session.start();
    await expect(
      readerGet(session, opsSnapshot, "raw", { fetch: fetcher }),
    ).rejects.toMatchObject({ status: 503, failure: "unavailable" });
    expect(
      calls.map((call) => new Headers(call.init.headers).get("authorization")),
    ).toEqual(["Bearer synthetic.jws.1", "Bearer synthetic.jws.2"]);
    session.logout();
  });

  it("raw mode reaches only the ops routes, with their exact params", async () => {
    const { fetcher, calls } = network(() => json({}));
    const session = makeSession(fetcher);
    await session.start();
    for (const path of [
      `${opsSnapshot}?x=1`,
      `${opsSnapshot}?wait=25`,
      `${opsSnapshot}x`,
      `${opsSnapshot}#x`,
      opsEvents,
      `${opsEvents}?after=0`,
      `${opsEvents}?limit=500`,
      `${opsEvents}?after=0&after=1&limit=500`,
      `${opsEvents}?after=0&limit=500&wait=25&wait=1`,
      `${opsEvents}?after=0&limit=500&device=pro`,
      "/v1/ops/",
      `//evil.example${opsSnapshot}`,
      `https://evil.example${opsSnapshot}`,
      "/v1/data/status",
      `/v1/data/records/${recordId}?body_offset=0&body_limit=32000`,
      "/v1/health/daily?days=7",
      "/v1/data/entities/ent-sample",
    ])
      await expect(
        readerGet(session, path, "raw", { fetch: fetcher }),
        path,
      ).rejects.toMatchObject({ failure: "malformed" });
    expect(calls).toHaveLength(0);
    for (const path of [
      opsSnapshot,
      `${opsEvents}?after=0&limit=500`,
      `${opsEvents}?after=12&limit=500&wait=25`,
      `${opsEvents}?limit=500&after=3&wait=0`,
    ])
      await readerGet(session, path, "raw", { fetch: fetcher });
    expect(calls.map((call) => call.url.href)).toEqual([
      `${PRIVATE_READER_ORIGIN}/v1/ops/snapshot`,
      `${PRIVATE_READER_ORIGIN}/v1/ops/events?after=0&limit=500`,
      `${PRIVATE_READER_ORIGIN}/v1/ops/events?after=12&limit=500&wait=25`,
      `${PRIVATE_READER_ORIGIN}/v1/ops/events?limit=500&after=3&wait=0`,
    ]);
    session.logout();
  });

  it("moves the events builder and raw gate together when the generated pin changes", async () => {
    const changedPath = "/v1/ops/events-next";
    vi.doMock("./generated/ops", async () => ({
      ...(await vi.importActual<typeof import("./generated/ops")>(
        "./generated/ops",
      )),
      OPS_EVENTS_PATH: changedPath,
    }));
    vi.resetModules();
    const { fetcher, calls } = network(() => json({}));
    const session = makeSession(fetcher);
    try {
      const { opsEventsPath } = await import("./ops-events");
      const { readerGet: pinnedReaderGet } =
        await import("./private-reader-fetch");
      await session.start();
      const path = opsEventsPath(12, 500, 25);
      expect(path).toBe(`${changedPath}?after=12&limit=500&wait=25`);
      const response = await pinnedReaderGet(session, path, "raw", {
        fetch: fetcher,
      });
      expect(response.status).toBe(200);
      await expect(
        pinnedReaderGet(
          session,
          "/v1/ops/events?after=12&limit=500&wait=25",
          "raw",
          { fetch: fetcher },
        ),
      ).rejects.toMatchObject({ failure: "malformed" });
      await expect(
        pinnedReaderGet(session, path, "json", { fetch: fetcher }),
      ).rejects.toMatchObject({ failure: "malformed" });
      expect(calls.map((call) => call.url.href)).toEqual([
        `${PRIVATE_READER_ORIGIN}${path}`,
      ]);
    } finally {
      session.logout();
      vi.doUnmock("./generated/ops");
      vi.resetModules();
    }
  });

  it("json mode never reaches an ops route", async () => {
    const { fetcher, calls } = network(() => json({}));
    const session = makeSession(fetcher);
    await session.start();
    for (const path of [
      opsSnapshot,
      `${opsEvents}?after=0&limit=500`,
      `${opsEvents}?after=0&limit=500&wait=25`,
    ]) {
      await expect(
        readerFetch(session, path, { fetch: fetcher }),
        path,
      ).rejects.toMatchObject({ failure: "malformed" });
      await expect(
        readerGet(session, path, "json", { fetch: fetcher }),
        path,
      ).rejects.toMatchObject({ failure: "malformed" });
    }
    expect(calls).toHaveLength(0);
    session.logout();
  });

  it("readerFetch sends the bearer alone, whatever its options carry", async () => {
    const { fetcher, calls } = network();
    const session = makeSession(fetcher);
    await session.start();
    const options = { fetch: fetcher, headers: { "X-Scope": "ops:read" } };
    await readerFetch(session, "/v1/data/status", options);
    expect(calls[0]!.init.headers).toEqual({
      Authorization: "Bearer synthetic.jws.1",
    });
    session.logout();
  });

  it("keeps the shared constants module import-free", () => {
    // The server credential route and the browser readers both import it,
    // so it must pull in neither signing code nor React. (A variable path
    // keeps Vite from turning the URL into an asset URL.)
    const file = "./generated/private-reader.ts";
    const source = readFileSync(
      fileURLToPath(new URL(file, import.meta.url)),
      "utf8",
    );
    expect(source).not.toMatch(
      /^\s*import\b|\bfrom\s+["']|\brequire\(|\bimport\(/m,
    );
  });

  it("exactScope passes only its one scope and clears anything else as denied", () => {
    const source = (state: ReturnType<BearerSource["getState"]>) => {
      const deny = vi.fn();
      const session: BearerSource = {
        bearer: () => "synthetic",
        renew: async () => state,
        deny,
        getState: () => state,
      };
      return { session, deny };
    };
    const ready = (scope: string[]) =>
      source({
        status: "ready",
        credential: { credential: "synthetic", scope, expiresAt: 0 },
      });

    const exact = ready(["ops:read"]);
    expect(() => exactScope(exact.session, "ops:read")()).not.toThrow();
    expect(exact.deny).not.toHaveBeenCalled();
    // Not ready: no credential to refuse; the transport reports expiry.
    const idle = source({ status: "idle" });
    expect(() => exactScope(idle.session, "ops:read")()).not.toThrow();
    expect(idle.deny).not.toHaveBeenCalled();

    for (const scope of [
      ["ops:read", "data:read"],
      ["data:read"],
      ["OPS:READ"],
      [],
    ]) {
      const other = ready(scope);
      let thrown: unknown;
      try {
        exactScope(other.session, "ops:read")();
      } catch (error) {
        thrown = error;
      }
      expect(thrown, String(scope)).toBeInstanceOf(PrivateReaderError);
      expect(thrown).toMatchObject({ status: 403, failure: "forbidden" });
      expect(other.deny).toHaveBeenCalledTimes(1);
    }
  });
});

describe("revision history cap", () => {
  const revisions = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      revision_id: `rev-${String(index).padStart(32, "0")}`,
      source_version: `v${index}`,
      observed_at: observed,
      source_modified_at: null,
    }));
  const render = async (record: Record<string, unknown>) => {
    await act(async () =>
      root.render(
        <RecordPanel
          record={parseRecord(record)}
          busy={false}
          failure={null}
          onMore={() => {}}
        />,
      ),
    );
    return container.textContent ?? "";
  };

  it("counts the capped history as 100+, with the reason as its tooltip", async () => {
    const text = await render({
      ...fixtureRecord,
      history_limit: 100,
      revisions: revisions(100),
    });
    expect(text).toContain("100+");
    expect(text).not.toMatch(/Showing the latest/);
    expect(
      container.querySelector(
        '[title="Latest 100 revisions; older ones are kept"]',
      ),
    ).not.toBeNull();
    // The history is a compact timeline in view, never paged.
    const history = container.querySelector('[aria-label="Revision history"]')!;
    expect(history.querySelectorAll("li")).toHaveLength(100);
    // Its only buttons copy each source version.
    const buttons = [...history.querySelectorAll("button")];
    expect(buttons).toHaveLength(100);
    for (const button of buttons)
      expect(button.getAttribute("aria-label")).toBe("Copy source version");
    // The latest 100 cannot say which revision number each is.
    expect(history.textContent).not.toMatch(/Revision \d/);
  });

  it("counts a history under the cap exactly", async () => {
    const text = await render({ ...fixtureRecord, history_limit: 100 });
    expect(text).not.toContain("100+");
    const history = container.querySelector('[aria-label="Revision history"]')!;
    // Newest first, numbered, each with its source version.
    const items = [...history.querySelectorAll("li")];
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Revision 2Current.*v2$/),
      expect.stringMatching(/Revision 1v1$/),
    ]);
  });

  it("shows times as people read them, never raw ISO text", async () => {
    await render({ ...fixtureRecord, history_limit: 100 });
    await click("Technical");
    const text = container.textContent ?? "";
    expect(text).not.toContain(observed);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  });
});

describe("private Data workspace", () => {
  function shell(
    session: PrivateReaderSession,
    fetcher: typeof fetch,
    path = "/data/records",
    dataEnabled = true,
  ) {
    window.history.replaceState(null, "", path);
    return (
      <PrivateShell
        initialPath={path}
        dataEnabled={dataEnabled}
        session={session}
        fetch={fetcher}
        enabled={false}
      />
    );
  }
  async function openWorkspace(
    session: PrivateReaderSession,
    fetcher: typeof fetch,
    path = "/data/records",
  ) {
    await act(async () => root.render(shell(session, fetcher, path)));
    // The session opens on its own: no click, no explanation.
    await settle();
    await settle();
    expect(container.textContent).not.toMatch(/memory only|credential/i);
  }
  const h1 = () => container.querySelector("h1")?.textContent;
  // Records reads the source catalog once, for the names Sources gives
  // each source; list and record reads are asserted apart from it.
  const isCatalog = (call: { url: URL }) =>
    call.url.pathname === PRIVATE_READER_ROUTES.sources;
  // So is what the store holds per kind, for the Type menu.
  const isCounts = (call: { url: URL }) =>
    call.url.pathname === PRIVATE_READER_ROUTES.status;
  const readerCalls = (calls: { url: URL }[]) =>
    calls
      .filter((call) => !isCatalog(call) && !isCounts(call))
      .map((call) => call.url.pathname + call.url.search);
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("says the reader is off, with no session control", async () => {
    const { fetcher, spy } = network();
    await act(async () =>
      root.render(shell(makeSession(fetcher), fetcher, "/data/records", false)),
    );
    expect(container.textContent).toContain("Reader off");
    expect(container.querySelector('[aria-label="Lock session"]')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("searches, opens a record in place and returns to its row", async () => {
    const { fetcher, calls } = network();
    await openWorkspace(makeSession(fetcher), fetcher);
    expect(h1()).toBe("Records");
    await search("Fixture");
    await settle();
    expect(container.textContent).toContain("Synthetic note");
    await click("Synthetic note");
    await settle();
    expect(window.location.pathname).toBe(`/data/records/${recordId}`);
    const detail = container.querySelector(
      '[aria-label="Synthetic note details"]',
    )!;
    expect(detail.textContent).toContain("Fixture text only.");
    // On its own the record is the page: its title is an H1, and CSS sets
    // the list's header aside.
    expect(detail.querySelector("h1")?.textContent).toBe("Synthetic note");
    expect(
      container
        .querySelector(".data-workspace")
        ?.getAttribute("data-record-open"),
    ).toBe("true");
    expect(readerCalls(calls)).toEqual([
      `${PRIVATE_READER_ROUTES.search}?q=&limit=60&offset=0`,
      `${PRIVATE_READER_ROUTES.search}?q=Fixture&limit=60&offset=0`,
      `${PRIVATE_READER_ROUTES.record}${recordId}?body_offset=0&body_limit=32000`,
    ]);
    await click("Back to records");
    await popped("/data/records");
    expect(
      container.querySelector('[aria-label="Synthetic note details"]'),
    ).toBeNull();
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(document.activeElement?.textContent).toBe("Synthetic note");
    // The list was kept, not read again, and the catalog read once.
    expect(readerCalls(calls)).toHaveLength(3);
    expect(calls.filter(isCatalog)).toHaveLength(1);
  });

  it("closes a record on Escape", async () => {
    const { fetcher } = network();
    await openWorkspace(makeSession(fetcher), fetcher);
    await click("Synthetic note");
    await settle();
    await act(async () =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    await popped("/data/records");
    expect(h1()).toBe("Records");
  });

  it("opens a record from its URL without reading the hidden list", async () => {
    const { fetcher, calls } = network();
    await openWorkspace(
      makeSession(fetcher),
      fetcher,
      `/data/records/${recordId}`,
    );
    expect(container.textContent).toContain("Fixture text only.");
    expect(readerCalls(calls)).toEqual([
      `${PRIVATE_READER_ROUTES.record}${recordId}?body_offset=0&body_limit=32000`,
    ]);
    // A record reached by its URL closes onto the list, which reads then.
    await click("Back to records");
    await settle();
    expect(window.location.pathname).toBe("/data/records");
    expect(readerCalls(calls).at(-1)).toBe(
      `${PRIVATE_READER_ROUTES.search}?q=&limit=60&offset=0`,
    );
  });

  it("filters by kind from the route, by System's own kind names", async () => {
    const { fetcher, calls } = network();
    await openWorkspace(
      makeSession(fetcher),
      fetcher,
      "/data/records?kind=contact",
    );
    expect(
      calls
        .filter((call) => !isCatalog(call) && !isCounts(call))
        .map((call) => call.url.search),
    ).toEqual(["?q=&limit=60&offset=0&kind=contact"]);
    const entries = window.history.length;
    await click("Type: Contacts");
    const notes = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ].find((item) => item.textContent?.trim() === "Notes");
    expect(notes).toBeTruthy();
    await act(async () => notes!.click());
    await settle();
    expect(window.location.search).toBe("?kind=note");
    expect(calls.at(-1)?.url.search).toBe("?q=&limit=60&offset=0&kind=note");
    // A filter replaces the entry rather than adding one.
    expect(window.history.length).toBe(entries);
  });

  it("filters to a source, with a menu that clears it", async () => {
    const other = {
      ...fixtureRecord,
      record_id: `rec-${"1".repeat(32)}`,
      source_id: "other",
      title: "Other note",
    };
    const { fetcher, calls } = network((url) =>
      url.pathname === PRIVATE_READER_ROUTES.search
        ? url.searchParams.has("source")
          ? json({ error: "invalid_request" }, 400)
          : json(
              envelope({
                items: [fixtureRecord, other],
                total: 2,
                next_offset: null,
              }),
            )
        : json(fixtures[url.pathname]),
    );
    await openWorkspace(
      makeSession(fetcher),
      fetcher,
      "/data/records?source=synthetic",
    );
    expect(container.textContent).toContain("Synthetic note");
    expect(container.textContent).not.toContain("Other note");
    // An older reader rejects the scoped request, so the list scans its pages.
    expect(
      calls
        .filter((call) => call.url.pathname === PRIVATE_READER_ROUTES.search)
        .map((call) => call.url.search),
    ).toEqual([
      "?q=&limit=60&offset=0&source=synthetic",
      "?q=&limit=60&offset=0",
    ]);
    const entries = window.history.length;
    await click("Source: Synthetic");
    const allSources = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ].find((item) => item.textContent?.includes("All sources"))!;
    expect(allSources).toBeDefined();
    await act(async () => allSources.click());
    await settle();
    expect(window.location.search).toBe("");
    expect(container.textContent).toContain("Other note");
    expect(window.history.length).toBe(entries);
  });

  it("opens on recent records and allows an empty search", async () => {
    const { fetcher, calls } = network();
    await openWorkspace(makeSession(fetcher), fetcher);
    expect(container.textContent).toContain("Synthetic note");
    await search("");
    await settle();
    const searches = calls.filter(
      (call) => call.url.pathname === PRIVATE_READER_ROUTES.search,
    );
    expect(searches.map((call) => call.url.search)).toEqual([
      "?q=&limit=60&offset=0",
      "?q=&limit=60&offset=0",
    ]);
  });

  it("resets a draft query before its debounce fires", async () => {
    const { fetcher, calls } = network();
    await openWorkspace(
      makeSession(fetcher),
      fetcher,
      "/data/records?kind=note",
    );
    await act(async () => {
      const input = container.querySelector("input")!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "pending search");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Reset filters");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(container.querySelector("input")?.value).toBe("");
    expect(document.activeElement).toBe(container.querySelector("input"));
    expect(window.location.search).toBe("");
    expect(
      calls.some((call) => call.url.searchParams.get("q") === "pending search"),
    ).toBe(false);
  });

  it("clears a search from the field and reads the full list at once", async () => {
    const { fetcher, calls } = network();
    await openWorkspace(makeSession(fetcher), fetcher);
    await search("Fixture");
    await settle();
    await click("Clear Search records");
    await settle();
    expect(calls.at(-1)?.url.search).toBe("?q=&limit=60&offset=0");
    expect(container.querySelector("input")?.value).toBe("");
  });

  it("opens a source, then its records, and one reset clears", async () => {
    const { fetcher, calls } = network((url) =>
      url.pathname === PRIVATE_READER_ROUTES.search &&
      url.searchParams.has("source")
        ? json(
            envelope({
              source: url.searchParams.get("source"),
              items: [],
              total: 0,
              next_offset: null,
            }),
          )
        : json(fixtures[url.pathname]),
    );
    await openWorkspace(makeSession(fetcher), fetcher, "/data/sources");
    expect(h1()).toBe("Sources");
    expect(
      container.querySelector('table[aria-label="Sources"]'),
    ).not.toBeNull();
    // A source reads by name, with its id as the tooltip.
    expect(container.textContent).toContain("Second source");
    expect(container.querySelector('[title="second-source"]')).not.toBeNull();
    await click("Second source");
    await settle();
    expect(window.location.pathname + window.location.search).toBe(
      "/data/sources?source=second-source",
    );
    await click("Show its records");
    await settle();
    await settle();
    expect(window.location.pathname + window.location.search).toBe(
      "/data/records?source=second-source",
    );
    expect(h1()).toBe("Records");
    // Nothing from that source: one reset clears the search and filters.
    expect(container.textContent).toContain("No matching records");
    const before = calls.length;
    await click("Clear filters");
    await settle();
    expect(window.location.search).toBe("");
    expect(calls).toHaveLength(before + 1);
    expect(container.textContent).toContain("Synthetic note");
  });

  it("locking the session clears private data from the page", async () => {
    const { fetcher } = network();
    const session = makeSession(fetcher);
    await openWorkspace(session, fetcher);
    await search("Fixture");
    await settle();
    expect(container.textContent).toContain("Synthetic note");
    await click("Lock session");
    expect(container.textContent).toContain("Session locked");
    expect(container.textContent).toContain("Unlock");
    expect(container.textContent).not.toContain("Synthetic note");
    expect(session.bearer()).toBeNull();
  });

  it("page hide ends the session", async () => {
    const { fetcher } = network();
    const session = makeSession(fetcher);
    await openWorkspace(session, fetcher);
    await act(async () => window.dispatchEvent(new Event("pagehide")));
    expect(session.getState()).toEqual({ status: "cleared", reason: "logout" });
    expect(container.textContent).not.toContain("Synthetic note");
  });

  it("expiry clears the UI when renewal never lands", async () => {
    let clock = Date.now();
    const timers: { callback: () => void; ms: number }[] = [];
    const { fetcher } = network();
    let renewals = 0;
    const issuing: typeof fetch = async (input, init) => {
      if (String(input).includes("/api/private-reader/credential")) {
        renewals += 1;
        if (renewals > 1) return new Promise<Response>(() => {});
      }
      return fetcher(input, init);
    };
    const session = makeSession(issuing, {
      now: () => clock,
      setTimer: (callback, ms) => {
        timers.push({ callback, ms });
        return timers.length;
      },
      clearTimer: () => {},
    });
    await openWorkspace(session, issuing);
    await search("Fixture");
    await settle();
    expect(container.textContent).toContain("Synthetic note");
    // Renewal fires first and hangs; then the credential expires.
    const byDelay = [...timers].sort((a, b) => a.ms - b.ms);
    await act(async () => byDelay[0]!.callback());
    clock += 60_000;
    await act(async () => byDelay[1]!.callback());
    expect(session.getState()).toEqual({
      status: "cleared",
      reason: "expired",
    });
    expect(container.textContent).toContain("Session expired");
    expect(container.textContent).not.toContain("Synthetic note");
  });

  it.each([503, 500])(
    "distinguishes unavailable issuance %s and permits explicit retry",
    async (status) => {
      const fetcher = vi.fn(async () => json({ error: "fixture" }, status));
      const session = makeSession(fetcher as typeof fetch);
      await act(async () =>
        root.render(shell(session, fetcher as typeof fetch)),
      );
      await settle();
      await settle();
      expect(container.textContent).toContain("Credential not issued");
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      const before = fetcher.mock.calls.length;
      await click("Try again");
      await act(() => new Promise((resolve) => setTimeout(resolve, 450)));
      expect(fetcher.mock.calls.length).toBeGreaterThan(before);
      expect(container.textContent).toContain("Credential not issued");
    },
  );
  it.each([401, 403])(
    "locks owner refusal %s and offers fresh-document reentry without replay",
    async (status) => {
      const fetcher = vi.fn<typeof fetch>(async () =>
        json({ error: "unauthorized" }, status),
      );
      const session = makeSession(fetcher);
      await act(async () => root.render(shell(session, fetcher)));
      await settle();
      await settle();
      expect(container.textContent).toContain("Session ended");
      const reentry = [...container.querySelectorAll("a")].find((link) =>
        link.textContent?.includes("Sign in again"),
      );
      expect(reentry?.getAttribute("href")).toBe("/data/records");
      // The shell normally intercepts Data anchors. Reentry must bubble no
      // farther than the link, leaving its default real-document navigation.
      const intercepted = vi.fn();
      document.addEventListener("click", intercepted);
      reentry!.addEventListener("click", (event) => event.preventDefault(), {
        once: true,
      });
      await act(async () => reentry!.click());
      expect(intercepted).not.toHaveBeenCalled();
      document.removeEventListener("click", intercepted);
      expect(container.textContent).not.toContain("Try again");
      expect(fetcher).toHaveBeenCalledTimes(1);
      await settle();
      expect(fetcher).toHaveBeenCalledTimes(1);
      // A fresh document is required; retrying the same session cannot bypass it.
      await session.start();
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it("shows an unavailable reader instead of an empty store", async () => {
    const { fetcher } = network(() =>
      json({ error: "personal_context_unavailable" }, 503),
    );
    await openWorkspace(makeSession(fetcher), fetcher);
    // ap-mini answered, so it was reached: the reader's own hop.
    expect(container.textContent).toContain("Reader unavailable");
    expect(container.textContent).not.toContain("Mini did not respond in time");
    expect(container.textContent).not.toContain("No matching records");
  });

  it("never blames ap-mini for a request that failed with no reply", async () => {
    const { fetcher } = network(() => {
      throw new TypeError("Failed to fetch");
    });
    await openWorkspace(makeSession(fetcher), fetcher);
    expect(container.textContent).toContain("No answer from ap-mini");
    expect(container.textContent).not.toContain("Mini did not respond in time");
  });

  it("persists no private data and reads only logout metadata and the Hide private switch", async () => {
    const storage = [
      vi.spyOn(Storage.prototype, "setItem"),
      vi.spyOn(Storage.prototype, "getItem"),
    ];
    const idb = vi.fn();
    vi.stubGlobal("indexedDB", { open: idb });
    const cacheOpen = vi.fn();
    vi.stubGlobal("caches", { open: cacheOpen, match: cacheOpen });
    const register = vi.fn();
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register },
    });
    const { fetcher } = network();
    const session = makeSession(fetcher);
    await openWorkspace(session, fetcher);
    await search("Fixture");
    await settle();
    await click("Synthetic note");
    await settle();
    await click("Lock session");
    for (const spy of [storage[0], idb, cacheOpen, register])
      expect(spy).not.toHaveBeenCalled();
    const { recoveryLogoutGenerationKey, recoveryLogoutIntentKey } =
      await import("./browser-recovery");
    for (const [key] of storage[1]!.mock.calls)
      expect([
        recoveryLogoutGenerationKey,
        recoveryLogoutIntentKey,
        "admin:hide-private",
      ]).toContain(key);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  it("private reader sources name no persistence API", () => {
    for (const file of [
      "./private-reader-fetch.ts",
      "./private-reader-client.ts",
      "./generated/private-reader.ts",
      "../components/data/DataWorkspace.tsx",
      "../components/data/DataNotices.tsx",
      "../components/data/RecordsView.tsx",
      "../components/data/SourcesView.tsx",
      "../components/data/PrivateShell.tsx",
      "../components/data/data-model.ts",
      "../components/data/useDataSession.ts",
    ]) {
      const source = readFileSync(
        fileURLToPath(new URL(file, import.meta.url)),
        "utf8",
      ).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      for (const api of [
        "localStorage",
        "sessionStorage",
        "indexedDB",
        "caches",
        "serviceWorker",
        "document.cookie",
      ])
        expect(source, `${file} ${api}`).not.toContain(api);
    }
  });
});
