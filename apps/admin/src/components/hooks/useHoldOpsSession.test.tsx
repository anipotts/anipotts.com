// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import sample from "../../fixtures/ops_v1.sample.json";
import { OPS_CREDENTIAL_ENDPOINT, OPS_POLL_MS } from "../../lib/ops-reader";
import { useHoldOpsSession, useOpsStatus } from "./useOpsStatus";

const realSetTimeout = globalThis.setTimeout;
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => new Promise((resolve) => realSetTimeout(resolve, 0)));
  }
};
const reads = () => vi.mocked(fetch).mock.calls.length;
let issued = 0;

/** What the first draw showed, before any effect ran. */
const drawn: string[] = [];
function Page({ events }: { events: boolean }) {
  const { state } = useOpsStatus({ enabled: true, events });
  const text = `${state.connection}:${state.snapshot ? "snapshot" : "none"}`;
  drawn.push(text);
  return <output>{text}</output>;
}
function App({ page, locked = false }: { page: string; locked?: boolean }) {
  useHoldOpsSession(!locked);
  return page === "career" || locked ? null : (
    <Page key={page} events={page !== "sources"} />
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-21T18:00:10Z"));
  issued = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/editorial/csrf") return Response.json({ csrf: "t" });
      if (url === OPS_CREDENTIAL_ENDPOINT) {
        issued++;
        return Response.json({
          credential: "synthetic",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 1800,
        });
      }
      if (url.includes("events"))
        return Response.json({
          version: "ops_events_v1",
          items: [],
          next_after: null,
        });
      return Response.json(sample);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps one ops session across pages and draws it at once", async () => {
  const root = createRoot(document.createElement("div"));
  const show = (page: string) =>
    act(async () => root.render(<App page={page} />));
  await show("overview");
  await settle();
  for (const page of ["sources", "status", "career", "activity"]) {
    drawn.length = 0;
    await show(page);
    if (page !== "career") expect(drawn[0], page).toBe("connected:snapshot");
    await settle();
  }
  expect(issued).toBe(1);
  await act(async () => root.unmount());
  const after = reads();
  await act(() => vi.advanceTimersByTimeAsync(OPS_POLL_MS * 4));
  expect(reads()).toBe(after);
});

it("reads nothing while no page shows it, and reads again on return", async () => {
  const root = createRoot(document.createElement("div"));
  const show = (page: string) =>
    act(async () => root.render(<App page={page} />));
  await show("status");
  await settle();
  await show("career");
  const away = reads();
  await act(() => vi.advanceTimersByTimeAsync(OPS_POLL_MS * 8));
  await settle();
  expect(reads()).toBe(away);
  // Too old to show as current, so the page loads instead of warning.
  drawn.length = 0;
  await show("status");
  expect(drawn[0]).toBe("connecting:none");
  await settle();
  expect(drawn.at(-1)).toBe("connected:snapshot");
  expect(issued).toBe(1);
  await act(async () => root.unmount());
});

it("lets go of the session when admin locks", async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<App page="status" />));
  await settle();
  await act(async () => root.render(<App page="status" locked />));
  const locked = reads();
  await act(() => vi.advanceTimersByTimeAsync(OPS_POLL_MS * 4));
  await act(async () => window.dispatchEvent(new Event("pointerdown")));
  await settle();
  expect(reads()).toBe(locked);
  await act(async () => root.unmount());
});
