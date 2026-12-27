// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import sample from "../../fixtures/ops_v1.sample.json";
import { OPS_CREDENTIAL_ENDPOINT, OPS_POLL_MS } from "../../lib/ops-reader";
import { useOpsStatus } from "./useOpsStatus";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const realSetTimeout = globalThis.setTimeout;
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => new Promise((resolve) => realSetTimeout(resolve, 0)));
  }
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function Probe({
  enabled,
  events = false,
}: {
  enabled: boolean;
  events?: boolean;
}) {
  const { state } = useOpsStatus({ enabled, events });
  return (
    <output>
      {state.connection}:{state.snapshot ? "snapshot" : "none"}
    </output>
  );
}

describe("the ops session binding", () => {
  it("creates nothing and reads nothing while ops reads are off", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Probe enabled={false} />));
    expect(host.textContent).toBe("off:none");
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it("stays open without interaction, and reads again after time away", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T18:00:10Z"));
    const issued = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/editorial/csrf") return Response.json({ csrf: "t" });
        if (url === OPS_CREDENTIAL_ENDPOINT) {
          issued();
          return Response.json({
            credential: "cred",
            scope: ["ops:read"],
            expiresAt: Math.floor(Date.now() / 1000) + 60,
          });
        }
        return new Response(JSON.stringify(sample), {
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Probe enabled />));
    await settle();
    expect(host.textContent).toBe("connected:snapshot");
    expect(issued).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(20 * 60_000));
    await settle();
    expect(host.textContent).toBe("connected:snapshot");

    // Away with the timers stopped, as a phone does, then back.
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const change = () =>
      act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await change();
    const before = issued.mock.calls.length;
    vi.setSystemTime(Date.now() + 8 * 60 * 60_000);
    hidden.mockReturnValue(false);
    await change();
    await settle();
    expect(issued).toHaveBeenCalledTimes(before + 1);
    expect(host.textContent).toBe("connected:snapshot");
    hidden.mockRestore();
    await act(async () => root.unmount());
  });
});

it("shares one controller until the final consumer releases its session", async () => {
  vi.useFakeTimers();
  const issued = vi.fn();
  const eventReads = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/editorial/csrf")
        return Response.json({ csrf: "fixture" });
      if (url === OPS_CREDENTIAL_ENDPOINT) {
        issued();
        return Response.json({
          credential: "synthetic",
          scope: ["ops:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 1800,
        });
      }
      if (url.includes("events")) {
        eventReads();
        return Response.json({
          version: "ops_events_v1",
          items: [],
          next_after: null,
        });
      }
      return Response.json(sample);
    }),
  );
  const a = createRoot(document.createElement("div"));
  const b = createRoot(document.createElement("div"));
  try {
    await act(async () => {
      a.render(<Probe enabled />);
      b.render(<Probe enabled />);
    });
    await settle();
    expect(issued).toHaveBeenCalledTimes(1);
    expect(eventReads).not.toHaveBeenCalled();
    await act(async () => b.render(<Probe enabled events />));
    await settle();
    expect(eventReads).toHaveBeenCalled();
    expect(issued).toHaveBeenCalledTimes(1);
    await act(async () => b.unmount());
    const eventCount = eventReads.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(OPS_POLL_MS));
    await settle();
    expect(eventReads).toHaveBeenCalledTimes(eventCount);
    expect(issued).toHaveBeenCalledTimes(1);
    await act(async () => a.unmount());
    const reads = vi.mocked(fetch).mock.calls.length;
    await act(async () => window.dispatchEvent(new Event("pointerdown")));
    await act(() => vi.advanceTimersByTimeAsync(15 * 60_000));
    await settle();
    expect(vi.mocked(fetch).mock.calls.length).toBe(reads);
  } finally {
    await act(async () => {
      a.unmount();
      b.unmount();
    });
  }
});
