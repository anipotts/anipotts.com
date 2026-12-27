// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DataWorkspace } from "../components/data/DataWorkspace";
import type { DataRead } from "../data/personal-context";
import { createPrivateDataReader } from "./private-reader-fetch";
import { setHidePrivate } from "./hide-private";
import { createPrivateReaderSession } from "./private-reader-client";
import { SLOW_READ_LIFE_MS } from "./slow-reads";

const search = {
  method: "search",
  q: "",
  offset: 0,
  limit: 60,
  source: "synthetic-messages",
} satisfies DataRead;

type Sent = {
  url: URL;
  signal: AbortSignal;
  answer: (status?: number) => void;
};

const reply = (url: URL, status = 200) =>
  new Response(
    JSON.stringify({
      schema: "personal_context_data_v1",
      response_observed_at: "2026-12-01T00:00:00Z",
      data: {
        items: [],
        total: 0,
        next_offset: null,
        source: url.searchParams.get("source"),
      },
    }),
    { status, headers: { "Content-Type": "application/json" } },
  );

/** A signed-in session whose reader answers only when told to. */
function slowReader() {
  const sent: Sent[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "https://admin.example");
    if (url.pathname === "/api/private-reader/credential")
      return new Response(
        JSON.stringify({
          credential: "synthetic",
          scope: ["data:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 600,
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    return new Promise<Response>((resolve, reject) => {
      const signal = init!.signal!;
      signal.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
      sent.push({
        url,
        signal,
        answer: (status) => resolve(reply(url, status)),
      });
    });
  }) as typeof fetch;
  const session = createPrivateReaderSession({
    fetch: fetcher,
    csrf: async () => "c".repeat(64),
  });
  return { sent, fetcher, session };
}

beforeEach(() => {
  vi.useFakeTimers();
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
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("waits on the search still running when Records tries again", async () => {
  const { sent, fetcher, session } = slowReader();
  const host = document.body.appendChild(document.createElement("main"));
  const root = createRoot(host);
  const searches = () =>
    sent.filter(({ url }) => url.pathname.endsWith("/search"));
  await act(async () => {
    root.render(
      <DataWorkspace
        enabled
        route={{
          view: "records",
          kind: "all",
          id: null,
          source: search.source,
        }}
        navigate={() => {}}
        session={session}
        fetch={fetcher}
      />,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(searches()).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(5001));
  expect(host.textContent).toContain("Mini did not respond in time");
  const again = [...host.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Try again",
  )!;
  await act(async () => {
    again.click();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(searches()).toHaveLength(1);
  await act(async () => {
    searches()[0]!.answer();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(host.textContent).toContain("No matching records");
  await act(async () => root.unmount());
  host.remove();
});

it("keeps an answer that lands between tries, and gives it out once", async () => {
  const { sent, fetcher, session } = slowReader();
  await session.start();
  const first = createPrivateDataReader(session, { fetch: fetcher })(search);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await first).toMatchObject({ hop: "timeout" });
  sent[0]!.answer();
  await vi.advanceTimersByTimeAsync(0);
  // Another view of the same session has its own reader.
  const read = createPrivateDataReader(session, { fetch: fetcher });
  expect(await read(search)).toMatchObject({ state: "ready" });
  expect(sent).toHaveLength(1);
  void read(search);
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toHaveLength(2);
});

it("sends a different search, and cancels one the view has left", async () => {
  const { sent, fetcher, session } = slowReader();
  await session.start();
  const read = createPrivateDataReader(session, { fetch: fetcher });
  void read(search);
  await vi.advanceTimersByTimeAsync(5000);
  const left = new AbortController();
  void read({ ...search, q: "synthetic" }, left.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toHaveLength(2);
  left.abort();
  expect(sent[1]!.signal.aborted).toBe(true);
  expect(sent[0]!.signal.aborted).toBe(false);
});

it("drops a slow read when the session closes or its time is up", async () => {
  const { sent, fetcher, session } = slowReader();
  await session.start();
  const read = createPrivateDataReader(session, { fetch: fetcher });
  void read(search);
  await vi.advanceTimersByTimeAsync(5000);
  session.logout();
  expect(sent[0]!.signal.aborted).toBe(true);
  await session.start();
  void read(search);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent).toHaveLength(2);
  expect(sent[1]!.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(SLOW_READ_LIFE_MS);
  expect(sent[1]!.signal.aborted).toBe(true);
  void read(search);
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toHaveLength(3);
});

it("drops a slow read when private content is hidden", async () => {
  const { sent, fetcher, session } = slowReader();
  await session.start();
  void createPrivateDataReader(session, { fetch: fetcher })(search);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent[0]!.signal.aborted).toBe(false);
  setHidePrivate(true);
  expect(sent[0]!.signal.aborted).toBe(true);
  void createPrivateDataReader(session, { fetch: fetcher, covered: true })(
    search,
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(sent[1]!.url.searchParams.get("covered")).toBe("1");
  setHidePrivate(false);
});

it("holds the waiting try's deadline while admin renews the credential", async () => {
  const { sent, fetcher, session } = slowReader();
  await session.start();
  let renewed = () => {};
  const renew = session.renew;
  session.renew = async () => {
    await new Promise<void>((resolve) => (renewed = resolve));
    return renew();
  };
  const read = createPrivateDataReader(session, { fetch: fetcher });
  void read(search);
  await vi.advanceTimersByTimeAsync(5000);
  const again = read(search);
  await vi.advanceTimersByTimeAsync(4000);
  sent[0]!.answer(401);
  await vi.advanceTimersByTimeAsync(4000);
  renewed();
  await vi.advanceTimersByTimeAsync(0);
  sent[1]!.answer();
  expect(await again).toMatchObject({ state: "ready" });
});
