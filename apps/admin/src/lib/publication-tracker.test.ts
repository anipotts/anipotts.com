// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DirectPublicationStatus } from "./editorial-publication-status";
import {
  PublicationTracker,
  publicationStage,
  type PublicationState,
} from "./publication-tracker";

const job = (
  overrides: Partial<DirectPublicationStatus> = {},
): DirectPublicationStatus => ({
  mode: "direct",
  id: "operation-1",
  revision: 3,
  phase: "validate",
  version: 1,
  attempts: 0,
  dueAt: 0,
  lease: null,
  leaseUntil: 0,
  blocked: null,
  checkpoint: {},
  canCancel: true,
  queue: { position: null, pending: 0, head: null, alarmAt: null },
  publicationId: null,
  sourceSha256: "a".repeat(64),
  baselineSha256: "b".repeat(64),
  inventoryVersion: null,
  verifiedAt: null,
  superseded: false,
  ...overrides,
});
const live = { phase: "live", publicationId: "p1", verifiedAt: 1 } as const;

let hidden = false;
let stop: (() => void) | undefined;
beforeEach(() => {
  hidden = false;
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function setHidden(value: boolean) {
  hidden = value;
  document.dispatchEvent(new Event("visibilitychange"));
}
function track(
  read: (
    id: string,
    signal: AbortSignal,
  ) => Promise<DirectPublicationStatus | null>,
) {
  const states: PublicationState[] = [];
  const reads = vi.fn(read);
  const tracker = new PublicationTracker(reads, (state) => states.push(state));
  stop = tracker.watch();
  return { tracker, reads, states };
}

it.each([
  ["none", null],
  ["publishing", job()],
  ["publishing", job({ phase: "commit", blocked: "media_missing" })],
  ["checking", job({ phase: "verify", publicationId: "p1" })],
  ["live", job(live)],
  ["unconfirmed", job({ ...live, verifiedAt: null })],
  ["unconfirmed", job({ ...live, blocked: "verification_failed" })],
  ["unconfirmed", job({ ...live, superseded: true })],
  ["stopped", job({ phase: "cancelled" })],
  ["stopped", job({ phase: "cancelled", publicationId: "p1" })],
] as const)("names the %s stage", (stage, value) => {
  expect(publicationStage(value)).toBe(stage);
});

it("polls an unfinished publication until it is verified", async () => {
  const answers = [job({ phase: "verify", publicationId: "p1" }), job(live)];
  const { tracker, reads } = track(async () => answers.shift()!);
  tracker.show(job());
  await vi.advanceTimersByTimeAsync(999);
  expect(reads).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(publicationStage(tracker.state.job)).toBe("checking");
  await vi.advanceTimersByTimeAsync(1500);
  expect(publicationStage(tracker.state.job)).toBe("live");
  await vi.advanceTimersByTimeAsync(120000);
  expect(reads).toHaveBeenCalledTimes(2);
});

it("asks less and less often while nothing changes", async () => {
  const { tracker, reads } = track(async () => job());
  tracker.show(job());
  await vi.advanceTimersByTimeAsync(10_000);
  expect(reads.mock.calls.length).toBeGreaterThanOrEqual(4);
  const early = reads.mock.calls.length;
  await vi.advanceTimersByTimeAsync(80_000);
  expect(reads.mock.calls.length - early).toBeLessThanOrEqual(11);
  // Progress makes it quick again.
  tracker.show(job({ version: 2 }));
  reads.mockClear();
  await vi.advanceTimersByTimeAsync(1000);
  expect(reads).toHaveBeenCalledTimes(1);
});

it("tells a waiting caller when the website changed", async () => {
  const activated = job({ phase: "verify", publicationId: "p1" });
  const { tracker } = track(async () => activated);
  tracker.show(job());
  const arrived = tracker.arrived("operation-1", 5000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await arrived).toBe(activated);
});

it.each([
  ["needs its owner", job({ blocked: "media_missing" }), "blocked"],
  ["was stopped", job({ phase: "cancelled" }), "cancelled"],
] as const)("stops waiting once it %s", async (_, next, found) => {
  const { tracker } = track(async () => next);
  tracker.show(job());
  const arrived = tracker.arrived("operation-1", 5000);
  await vi.advanceTimersByTimeAsync(1000);
  const result = await arrived;
  expect([result?.phase, result?.blocked && "blocked"]).toContain(found);
});

it("stops waiting when it takes too long or another one is shown", async () => {
  const { tracker } = track(async () => job());
  tracker.show(job());
  const slow = tracker.arrived("operation-1", 5000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await slow).toBeNull();
  const replaced = tracker.arrived("operation-1", 5000);
  tracker.show(job({ id: "operation-2" }));
  expect(await replaced).toBeNull();
});

it("reads a blocked publication every 30 seconds", async () => {
  const blocked = job({ blocked: "media_missing" });
  const { tracker, reads } = track(async () => blocked);
  tracker.show(blocked);
  await vi.advanceTimersByTimeAsync(29999);
  expect(reads).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30001);
  expect(reads).toHaveBeenCalledTimes(2);
});

it.each([
  ["a failed read", () => Promise.reject(new Error("offline"))],
  ["a read without a publication", () => Promise.resolve(null)],
])("keeps the last status through %s and tries again", async (_, fail) => {
  const answers = [fail, async () => job({ version: 2 })];
  const { tracker } = track(() => answers.shift()!());
  const shown = job();
  tracker.show(shown);
  await vi.advanceTimersByTimeAsync(1000);
  expect(tracker.state).toEqual({ job: shown, stale: true });
  await vi.advanceTimersByTimeAsync(1500);
  expect(tracker.state).toEqual({ job: job({ version: 2 }), stale: false });
});

it("aborts the read in flight when the page is hidden", async () => {
  const signals: AbortSignal[] = [];
  let answer!: (value: DirectPublicationStatus) => void;
  const { tracker, reads } = track((_, signal) => {
    signals.push(signal);
    return new Promise((resolve) => (answer = resolve));
  });
  const shown = job();
  tracker.show(shown);
  await vi.advanceTimersByTimeAsync(1000);
  setHidden(true);
  expect(signals[0]!.aborted).toBe(true);
  answer(job(live));
  await vi.advanceTimersByTimeAsync(60000);
  expect(tracker.state).toEqual({ job: shown, stale: false });
  setHidden(false);
  await vi.advanceTimersByTimeAsync(1499);
  expect(reads).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(reads).toHaveBeenCalledTimes(2);
});

it("ignores a late answer once a newer status is shown", async () => {
  let answer!: (value: DirectPublicationStatus) => void;
  const { tracker } = track(() => new Promise((resolve) => (answer = resolve)));
  tracker.show(job());
  await vi.advanceTimersByTimeAsync(4000);
  const stopped = job({ phase: "cancelled" });
  tracker.show(stopped);
  answer(job({ phase: "commit" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(tracker.state.job).toBe(stopped);
});

it.each(["cleared", "no longer watched"])(
  "sends nothing once %s",
  async (how) => {
    const { tracker, reads, states } = track(async () => job());
    tracker.show(job());
    if (how === "cleared") tracker.show(null);
    else stop!();
    const seen = states.length;
    await vi.advanceTimersByTimeAsync(120000);
    expect(reads).not.toHaveBeenCalled();
    expect(states).toHaveLength(seen);
  },
);

it("marks a shown status stale and recovers on the next read", async () => {
  const { tracker } = track(async () => job({ version: 2 }));
  tracker.markStale();
  expect(tracker.state).toEqual({ job: null, stale: false });
  tracker.show(job());
  tracker.markStale();
  expect(tracker.state.stale).toBe(true);
  await vi.advanceTimersByTimeAsync(4000);
  expect(tracker.state).toEqual({ job: job({ version: 2 }), stale: false });
});
