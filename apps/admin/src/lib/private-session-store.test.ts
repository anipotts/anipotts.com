// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
let track: typeof import("./private-session-store").trackPrivateSession;
let create: typeof import("./private-reader-client").createPrivateReaderSession;
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  localStorage.clear();
  ({ trackPrivateSession: track } = await import("./private-session-store"));
  ({ createPrivateReaderSession: create } =
    await import("./private-reader-client"));
});
afterEach(() => vi.useRealTimers());
it("cross-tab logout immediately clears bearer and cannot reopen on return", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    json({
      credential: "synthetic",
      scope: ["ops:read"],
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    }),
  );
  const session = create({ fetch: fetcher, csrf: async () => "fixture" });
  const policy = track(session);
  await session.start();
  expect(session.bearer()).toBe("synthetic");
  const { logoutGenerationKey: logoutKey } = await import("./editorial-logout");
  window.dispatchEvent(new StorageEvent("storage", { key: logoutKey }));
  expect(session.bearer()).toBeNull();
  expect(policy.endedByOwner).toBe(true);
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(session.getState().status).toBe("cleared");
});
it("pagehide clears custody and BFCache resume cannot reuse a late credential", async () => {
  let finish!: (response: Response) => void;
  const fetcher = vi.fn<typeof fetch>(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const session = create({ fetch: fetcher, csrf: async () => "fixture" });
  track(session);
  const pending = session.start();
  await Promise.resolve();
  window.dispatchEvent(new Event("pagehide"));
  finish(
    json({
      credential: "late",
      scope: ["data:read"],
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    }),
  );
  await pending;
  window.dispatchEvent(
    new PageTransitionEvent("pageshow", { persisted: true }),
  );
  expect(session.bearer()).toBeNull();
  await session.start();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

describe("the return rule", () => {
  const issued = () =>
    json({
      credential: "synthetic",
      scope: ["data:read"],
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    });
  const show = (is: boolean) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(!is);
    document.dispatchEvent(new Event("visibilitychange"));
  };
  async function open() {
    const fetcher = vi.fn<typeof fetch>(async () => issued());
    const session = create({ fetch: fetcher, csrf: async () => "fixture" });
    const policy = track(session);
    await session.start();
    fetcher.mockClear();
    return { fetcher, session, policy };
  }
  afterEach(() => vi.restoreAllMocks());

  it("stays open on screen without interaction, renewing through the gate", async () => {
    const { fetcher, session } = await open();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(session.bearer()).toBe("synthetic");
    expect(fetcher.mock.calls.length).toBeGreaterThan(50);
  });

  it("issues once when the page returns with its timers stopped", async () => {
    const { fetcher, session, policy } = await open();
    show(false);
    vi.setSystemTime(Date.now() + 8 * 60 * 60_000);
    show(true);
    expect(policy.reopening).toBe(true);
    expect(session.bearer()).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(session.bearer()).toBe("synthetic");
    expect(policy.reopening).toBe(false);
  });

  it("waits for the network, then says so once its tries are spent", async () => {
    const { fetcher, session, policy } = await open();
    fetcher.mockRejectedValue(new TypeError("offline"));
    show(false);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    show(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(policy.reopening).toBe(true);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(policy.reopening).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    fetcher.mockImplementation(async () => issued());
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(session.bearer()).toBe("synthetic");
  });

  it("does not reopen past a sign-in that ended while away", async () => {
    const { fetcher, session, policy } = await open();
    fetcher.mockImplementation(async () => new Response(null, { status: 401 }));
    show(false);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    show(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(session.bearer()).toBeNull();
    expect(policy).toEqual({ endedByOwner: true, reopening: false });
    show(false);
    show(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("a retired session cannot reopen", async () => {
    const { fetcher, session } = await open();
    const { releasePrivateSession } = await import("./private-session-store");
    releasePrivateSession(session);
    show(false);
    show(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).not.toHaveBeenCalled();
    expect(session.bearer()).toBeNull();
  });
});
