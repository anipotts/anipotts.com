// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import snapshot from "../../fixtures/ops_v1.sample.json";
import events from "../../fixtures/ops_events_v1.synthetic.json";
import data from "../../fixtures/data_v1.synthetic.json";
import { AdminOverview } from "./AdminOverview";
import { createPrivateReaderSession } from "../../lib/private-reader-client";
import {
  OPS_CREDENTIAL_ENDPOINT,
  OPS_EVENTS_POLL_MS,
  createOpsStatusController,
} from "../../lib/ops-reader";
import { tile, tileText } from "../workspace/board.fixture";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
// Response bodies resolve on real macrotasks; let them run between steps.
const realSetTimeout = globalThis.setTimeout;
const settle = async () => {
  for (let i = 0; i < 12; i++) {
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => new Promise((resolve) => realSetTimeout(resolve, 0)));
  }
};
afterEach(() => vi.useRealTimers());

const transition = (seq: number, from: string, to: string, at: string) => ({
  seq,
  at,
  kind: "transition",
  subject: "pc.writer",
  from_state: from,
  to_state: to,
  status: null,
  ms: null,
  detail: to === "ok" ? "last pass completed" : "last pass failed",
});

describe("private reads", () => {
  function reader() {
    const paths: string[] = [];
    const reply: Record<string, (reply: Response) => void> = {};
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/private-reader/credential")
        return Response.json({
          credential: "synthetic",
          scope: ["data:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        });
      const { pathname } = new URL(String(input), "https://admin.invalid");
      const name = pathname.endsWith("/sources") ? "sources" : "records";
      paths.push(name);
      return new Promise<Response>((done) => (reply[name] = done));
    }) as unknown as typeof fetch;
    const session = createPrivateReaderSession({
      fetch: fetcher,
      csrf: async () => "csrf",
    });
    const answer = (items: unknown[]) =>
      Response.json({
        schema: "personal_context_data_v1",
        response_observed_at: new Date().toISOString(),
        data: { items, total: items.length, next_offset: null },
      });
    const view = (
      <AdminOverview
        enabled={false}
        dataEnabled
        session={session}
        fetch={fetcher}
      />
    );
    return { paths, reply, session, answer, view };
  }

  it("reads records first, and each tile shows as soon as its own read is in", async () => {
    vi.useFakeTimers();
    const { paths, reply, session, answer, view } = reader();
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(view));
    await settle();
    expect(paths).toEqual(["records"]);
    await act(async () => reply.records!(answer([data.records[0]])));
    await settle();
    expect(tileText(host, "Records")).toContain("Robin Example");
    expect(paths).toEqual(["records", "sources"]);
    expect(tile(host, "Sources").getAttribute("aria-busy")).toBe("true");
    await act(async () => reply.sources!(answer(data.sources)));
    await settle();
    expect(tileText(host, "Sources")).toMatch(/^\d+ sources/);
    await act(async () => root.unmount());
    session.logout();
  });

  it("holds no other tile back when records cannot be read", async () => {
    vi.useFakeTimers();
    const { paths, reply, session, answer, view } = reader();
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(view));
    await settle();
    await act(async () => reply.records!(new Response(null, { status: 500 })));
    await settle();
    expect(tileText(host, "Records")).toBe("Couldn’t load");
    expect(paths).toContain("sources");
    await act(async () => reply.sources!(answer(data.sources)));
    await settle();
    expect(tileText(host, "Sources")).toMatch(/^\d+ sources/);
    await act(async () => root.unmount());
    session.logout();
  });

  it("shows what it had at once on return, and forgets it with the session", async () => {
    vi.useFakeTimers();
    const { paths, reply, session, answer, view } = reader();
    const host = document.createElement("div");
    let root = createRoot(host);
    await act(async () => root.render(view));
    await settle();
    await act(async () => reply.records!(answer([data.records[0]])));
    await settle();
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(view));
    expect(tileText(host, "Records")).toContain("Robin Example");
    expect(paths.filter((path) => path === "records")).toHaveLength(1);
    await act(async () => session.logout());
    expect(host.textContent).not.toContain("Robin Example");
    await act(async () => root.unmount());
  });
});

describe("live alerts on the overview", () => {
  it("keeps initial alerts loading until delayed history pages settle", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T18:00:10Z"));
    const quiet = structuredClone(snapshot);
    quiet.generated_at = "2026-09-21T18:00:00Z";
    for (const row of quiet.status) Object.assign(row, { state: "ok" });
    let first!: (reply: Response) => void;
    let last!: (reply: Response) => void;
    const waits: Array<string | null> = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === OPS_CREDENTIAL_ENDPOINT)
        return Response.json({
          credential: "synthetic",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      const url = new URL(String(input), "https://admin.invalid");
      if (url.pathname === "/v1/ops/snapshot") return Response.json(quiet);
      waits.push(url.searchParams.get("wait"));
      return new Promise<Response>((resolve) => {
        if (url.searchParams.get("after") === "0") first = resolve;
        else last = resolve;
      });
    }) as unknown as typeof fetch;
    const controller = createOpsStatusController({
      session: createPrivateReaderSession({
        fetch: fetcher,
        csrf: async () => "csrf",
        endpoint: OPS_CREDENTIAL_ENDPOINT,
      }),
      fetch: fetcher,
      isHidden: () => false,
      events: true,
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <AdminOverview dataEnabled={false} enabled controller={controller} />,
      ),
    );
    await settle();
    const loading = () => tile(host, "Alerts").getAttribute("aria-busy");
    expect(loading()).toBe("true");
    await act(async () =>
      first(
        Response.json({
          version: "ops_events_v1",
          items: [transition(1, "ok", "failing", "2026-09-21T18:00:01Z")],
          next_after: 1,
        }),
      ),
    );
    await settle();
    expect(loading()).toBe("true");
    expect(waits).toEqual([null, null]);
    await act(async () =>
      last(
        Response.json({
          version: "ops_events_v1",
          items: [transition(2, "failing", "ok", "2026-09-21T18:00:02Z")],
          next_after: null,
        }),
      ),
    );
    await settle();
    expect(controller.getState().eventsInitial).toBe("ready");
    expect(loading()).toBeNull();
    expect(tileText(host, "Alerts")).toMatch(/^None open/);
    await act(async () => root.unmount());
    controller.dispose();
    host.remove();
  });

  it("shows a new firing alert on the next poll and drops it when it resolves, with no reload", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T18:00:10Z"));
    const firstSight = events.items.filter(
      (item) => item.kind === "transition" && item.from_state === null,
    );
    const last = firstSight.at(-1)!.seq;
    let pending: unknown[] = [];
    const json = (body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        headers: { "content-type": "application/json", ...headers },
      });
    // Every entry ok at first sight, as the transitions say.
    const quiet = structuredClone(snapshot) as Record<string, any>;
    for (const row of quiet.status) Object.assign(row, { state: "ok" });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "https://admin.invalid");
      if (String(input) === OPS_CREDENTIAL_ENDPOINT)
        return Response.json({
          credential: "cred",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      if (url.pathname === "/v1/ops/snapshot")
        return json(quiet, { etag: '"a"' });
      const after = Number(url.searchParams.get("after"));
      const items = after === 0 ? firstSight : pending;
      if (after !== 0) pending = [];
      return json({ version: "ops_events_v1", items, next_after: null });
    }) as unknown as typeof fetch;
    const controller = createOpsStatusController({
      session: createPrivateReaderSession({
        fetch: fetcher,
        csrf: async () => "csrf",
        endpoint: OPS_CREDENTIAL_ENDPOINT,
      }),
      fetch: fetcher,
      isHidden: () => false,
      events: true,
      eventsWaitS: null,
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <AdminOverview dataEnabled={false} enabled controller={controller} />,
      ),
    );
    await settle();
    // Everything is ok at first sight.
    expect(tileText(host, "Alerts")).toMatch(/^None open/);

    pending = [transition(last + 1, "ok", "failing", "2026-09-21T18:00:05Z")];
    await act(() => vi.advanceTimersByTimeAsync(OPS_EVENTS_POLL_MS));
    await settle();
    expect(tileText(host, "Alerts")).toBe("1 openPersonal context writer");

    pending = [transition(last + 2, "failing", "ok", "2026-09-21T18:00:08Z")];
    await act(() => vi.advanceTimersByTimeAsync(OPS_EVENTS_POLL_MS));
    await settle();
    expect(tileText(host, "Alerts")).toMatch(/^None open/);
    await act(async () => root.unmount());
    host.remove();
  });

  it("names the failed hop instead of reading as all clear", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T18:00:10Z"));
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === OPS_CREDENTIAL_ENDPOINT)
        return Response.json({
          credential: "cred",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    const controller = createOpsStatusController({
      session: createPrivateReaderSession({
        fetch: fetcher,
        csrf: async () => "csrf",
        endpoint: OPS_CREDENTIAL_ENDPOINT,
      }),
      fetch: fetcher,
      isHidden: () => false,
      events: true,
      eventsWaitS: null,
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <AdminOverview dataEnabled={false} enabled controller={controller} />,
      ),
    );
    await settle();
    // The request failed at once with no reply: a block and a refused
    // connection look the same, so ap-mini is not called unreachable.
    for (const name of ["Alerts", "Status", "Activity"])
      expect(tileText(host, name)).toContain("No answer from ap-mini");
    expect(host.textContent).not.toContain("All clear");
    await act(async () => root.unmount());
    host.remove();
  });

  // The events feed failing is not all clear: the overview says so, as the
  // Alerts page does, and the snapshot's own problems still fire (A-31).
  it("A-31: says events are not current when their read fails, never all clear", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T18:00:10Z"));
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "https://admin.invalid");
      if (String(input) === OPS_CREDENTIAL_ENDPOINT)
        return Response.json({
          credential: "cred",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      if (url.pathname === "/v1/ops/snapshot")
        return new Response(JSON.stringify(snapshot), {
          headers: { "content-type": "application/json", etag: '"a"' },
        });
      return new Response(null, { status: 500 });
    }) as unknown as typeof fetch;
    const controller = createOpsStatusController({
      session: createPrivateReaderSession({
        fetch: fetcher,
        csrf: async () => "csrf",
        endpoint: OPS_CREDENTIAL_ENDPOINT,
      }),
      fetch: fetcher,
      isHidden: () => false,
      events: true,
      eventsWaitS: null,
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <AdminOverview dataEnabled={false} enabled controller={controller} />,
      ),
    );
    await settle();
    expect(controller.getState().eventsStale).toBe(true);
    // System's sample has pc.inference failing: it counts from the snapshot.
    expect(tileText(host, "Alerts")).toMatch(/^\d+ open/);
    expect(tileText(host, "Activity")).toContain("Events not current");
    await act(async () => root.unmount());
    host.remove();
  });

  // The reader keeps serving its last current.json when the sampler stops:
  // a snapshot two hours old with every row ok and no new events is not all
  // clear. The overview says what Observability says (A-31).
  it("A-31: says the sampler stopped when the snapshot is over a minute old", async () => {
    vi.useFakeTimers();
    const generated = Date.parse(snapshot.generated_at);
    vi.setSystemTime(new Date(generated + 2 * 60 * 60 * 1000));
    const quiet = structuredClone(snapshot) as Record<string, any>;
    for (const row of quiet.status) Object.assign(row, { state: "ok" });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "https://admin.invalid");
      if (String(input) === OPS_CREDENTIAL_ENDPOINT)
        return Response.json({
          credential: "cred",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        });
      if (url.pathname === "/v1/ops/snapshot")
        return new Response(JSON.stringify(quiet), {
          headers: { "content-type": "application/json", etag: '"a"' },
        });
      return new Response(
        JSON.stringify({
          version: "ops_events_v1",
          items: [],
          next_after: null,
        }),
        { headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const controller = createOpsStatusController({
      session: createPrivateReaderSession({
        fetch: fetcher,
        csrf: async () => "csrf",
        endpoint: OPS_CREDENTIAL_ENDPOINT,
      }),
      fetch: fetcher,
      isHidden: () => false,
      events: true,
      eventsWaitS: null,
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <AdminOverview dataEnabled={false} enabled controller={controller} />,
      ),
    );
    await settle();
    expect(tileText(host, "Alerts")).toBe("Not knownLast checked 2h ago");
    expect(tileText(host, "Status")).toBe("Last checked 2h ago");
    await act(async () => root.unmount());
    host.remove();
  });
});
