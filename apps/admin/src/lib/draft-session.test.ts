// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Draft, SaveResult } from "../editorial/draft-store";
import { DraftSession, type DraftSessionState } from "./draft-session";

const saved = (source: string, revision: number, overrides = {}) =>
  ({
    source,
    revision,
    updatedAt: 1,
    discardedAt: null,
    ...overrides,
  }) as unknown as Draft;
type Sent = { source: string; expectedRevision: number; requestId: string };
const accept = async (input: Sent): Promise<SaveResult> =>
  ({
    ok: true,
    draft: saved(input.source, input.expectedRevision + 1),
  }) as SaveResult;

let detach: () => void;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  detach();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function open({
  send = accept as (input: Sent) => Promise<SaveResult>,
  discarded = false,
} = {}) {
  const states: DraftSessionState[] = [];
  const sends = vi.fn(send);
  const session = new DraftSession((state) => states.push(state));
  detach = session.attach();
  session.open({ source: "saved", revision: 1, discarded }, sends);
  return { session, sends, states };
}
/** A field that holds typing until it is asked for it, as the body does. */
function type(session: DraftSession, text: string) {
  session.buffers.body.current = () => session.edit(text);
  session.typed();
}
/** A save the server cannot confirm, which only an explicit choice settles. */
const unconfirmed = async () =>
  ({ ok: false, code: "save_reconciliation_required" }) as SaveResult;

it("saves typing after a pause, taking the text from the field", async () => {
  const { session, sends } = open();
  type(session, "typed");
  expect(session.current?.source).toBe("saved");
  await vi.advanceTimersByTimeAsync(599);
  expect(sends).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(sends).toHaveBeenCalledWith(
    expect.objectContaining({ source: "typed", expectedRevision: 1 }),
  );
  expect(session.current).toMatchObject({ status: "saved", revision: 2 });
  expect(session.wouldLoseText()).toBe(false);
});

it("saves within three seconds of continuous typing", async () => {
  const { session, sends } = open();
  for (let elapsed = 0; elapsed < 3000; elapsed += 500) {
    session.edit(`typed ${elapsed}`);
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(sends).toHaveBeenCalledTimes(1);
});

it("reports a buffered field once, not on every keystroke", () => {
  const { session, states } = open();
  const before = states.length;
  for (let key = 0; key < 5; key++) session.typed();
  expect(states).toHaveLength(before + 1);
  expect(session.typing).toBe(5);
});

it("does not save a discarded draft until it is recovered", async () => {
  const { session, sends } = open({ discarded: true });
  session.edit("typed");
  await vi.advanceTimersByTimeAsync(5000);
  expect(sends).not.toHaveBeenCalled();
  session.resolve(saved("recovered", 2), false);
  session.edit("typed again");
  await vi.advanceTimersByTimeAsync(600);
  expect(sends).toHaveBeenCalledTimes(1);
});

it("starts no background save after the editor is gone", async () => {
  const { session, sends } = open();
  session.edit("typed");
  detach();
  session.edit("a field unmounting");
  await vi.advanceTimersByTimeAsync(5000);
  expect(sends).not.toHaveBeenCalled();
});

it("keeps edits through an offline save and retries the same request", async () => {
  let online = false;
  const { session, sends } = open({
    send: (input) =>
      online ? accept(input) : Promise.reject(new Error("offline")),
  });
  session.edit("typed");
  await session.save();
  expect(session.current).toMatchObject({
    source: "typed",
    status: "unsaved",
    saveFailed: true,
  });
  expect(session.wouldLoseText()).toBe(true);
  online = true;
  await session.save();
  expect(session.current?.status).toBe("saved");
  const [first, second] = sends.mock.calls;
  expect(second![0].requestId).toBe(first![0].requestId);
});

it("stops saving on a conflict until the owner chooses", async () => {
  const other = saved("their edit", 7);
  let conflicted = false;
  const { session, sends } = open({
    send: (input) => {
      if (conflicted) return accept(input);
      conflicted = true;
      return Promise.resolve({
        ok: false,
        code: "revision_conflict",
        current: other,
      } as SaveResult);
    },
  });
  session.edit("mine");
  await session.save();
  session.edit("mine, continued");
  await vi.advanceTimersByTimeAsync(5000);
  expect(sends).toHaveBeenCalledTimes(1);
  expect(session.current?.status).toBe("conflict");
  session.resolve(other, true);
  await session.save();
  expect(sends).toHaveBeenLastCalledWith(
    expect.objectContaining({ source: "mine, continued", expectedRevision: 7 }),
  );
});

it("makes fields drop their text when it is replaced", async () => {
  const { session } = open();
  type(session, "typed");
  const { replacement } = session.state;
  session.replaceBuffers();
  session.resolve(saved("theirs", 4), false);
  expect(session.state.replacement).toBe(replacement + 1);
  expect(session.state.buffered).toBe(false);
  expect(session.current).toMatchObject({ source: "theirs", status: "saved" });
});

it("keeps unsaved text for download when the session expires", async () => {
  const { session, sends } = open();
  type(session, "typed");
  session.close({ keepText: true });
  expect(session.current).toBeNull();
  expect(session.state.save?.source).toBe("typed");
  expect(session.wouldLoseText()).toBe(true);
  // A second expiry notice must not forget the text on screen.
  session.close({ keepText: true });
  expect(session.wouldLoseText()).toBe(true);
  session.typed();
  session.edit("too late");
  await expect(session.save()).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(5000);
  expect(session.state.save?.source).toBe("typed");
  expect(sends).not.toHaveBeenCalled();
});

it("drops everything on sign out, without saving buffered typing", async () => {
  const { session, sends } = open();
  type(session, "typed");
  session.close({ keepText: false });
  expect(session.state.save).toBeNull();
  expect(session.wouldLoseText()).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sends).not.toHaveBeenCalled();
});

it("warns about buffered typing without marking it saved", () => {
  const { session } = open();
  type(session, "saved");
  expect(session.wouldLoseText()).toBe(true);
  expect(session.state.buffered).toBe(true);
});

it("compares the saved draft and clears the comparison on a choice", async () => {
  const { session } = open({ send: unconfirmed });
  session.edit("mine");
  await session.save();
  const theirs = saved("theirs", 3);
  const loading = session.compare(async () => theirs);
  expect(session.state.comparison.status).toBe("loading");
  await loading;
  expect(session.state.comparison).toEqual({ status: "ready", draft: theirs });
  session.resolve(theirs, true);
  expect(session.state.comparison.status).toBe("none");
  expect(session.current).toMatchObject({ source: "mine", revision: 3 });
});

it("names a comparison that failed to load", async () => {
  const { session } = open({ send: unconfirmed });
  session.edit("mine");
  await session.save();
  const fail = () => Promise.reject(new Error("offline"));
  await session.compare(fail);
  expect(session.state.comparison).toEqual({ status: "load-failed" });
});

it("ignores a comparison that answers after moving on or signing out", async () => {
  const { session } = open({ send: unconfirmed });
  session.edit("mine");
  await session.save();
  await session.compare(
    async () => saved("theirs", 3),
    () => false,
  );
  expect(session.state.comparison.status).toBe("none");
  let answer!: (draft: Draft) => void;
  const late = session.compare(
    () => new Promise((resolve) => (answer = resolve)),
  );
  session.close({ keepText: false });
  answer(saved("theirs", 3));
  await late;
  expect(session.state).toMatchObject({
    save: null,
    comparison: { status: "none" },
  });
});

const offline = () => Promise.reject(new Error("offline"));
function setHidden(hidden: boolean) {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  document.dispatchEvent(new Event("visibilitychange"));
}

it("sends what was typed as soon as the page is hidden", async () => {
  const { session, sends } = open();
  type(session, "typed");
  setHidden(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(sends).toHaveBeenCalledWith(
    expect.objectContaining({ source: "typed" }),
  );
});

it("keeps trying a save that got no answer, then waits for the author", async () => {
  const { session, sends } = open({ send: offline });
  session.edit("typed");
  await vi.advanceTimersByTimeAsync(600);
  expect(sends).toHaveBeenCalledTimes(1);
  for (const [wait, total] of [
    [3_000, 2],
    [10_000, 3],
    [30_000, 4],
    [120_000, 4],
  ] as const) {
    await vi.advanceTimersByTimeAsync(wait);
    expect(sends).toHaveBeenCalledTimes(total);
  }
  const ids = new Set(sends.mock.calls.map(([input]) => input.requestId));
  expect(ids.size).toBe(1);
});

it.each([
  ["back online", () => window.dispatchEvent(new Event("online"))],
  ["shown again", () => setHidden(false)],
])("tries at once when the page is %s", async (_, happen) => {
  let online = false;
  const { session } = open({
    send: (input) => (online ? accept(input) : offline()),
  });
  session.edit("typed");
  await vi.advanceTimersByTimeAsync(600);
  expect(session.current?.saveFailed).toBe(true);
  online = true;
  happen();
  await vi.advanceTimersByTimeAsync(0);
  expect(session.current?.status).toBe("saved");
});

it("never repeats a save the server refused or cannot confirm", async () => {
  for (const code of [
    "invalid_draft_request",
    "save_reconciliation_required",
  ]) {
    const { session, sends } = open({
      send: async () => ({ ok: false, code }) as SaveResult,
    });
    session.edit("typed");
    await vi.advanceTimersByTimeAsync(600);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sends).toHaveBeenCalledTimes(1);
    detach();
  }
});

it("drops the browser's copy when an edit is undone before it is saved", async () => {
  const { session, sends } = open();
  const copy = { keep: vi.fn(), forget: vi.fn() };
  session.open({ source: "saved", revision: 1, discarded: false }, sends, copy);
  // The store's own save would settle it, so only the copy's time passes.
  session.edit("typed");
  await vi.advanceTimersByTimeAsync(450);
  expect(copy.keep).toHaveBeenCalledWith({ source: "typed", revision: 1 });
  expect(copy.forget).not.toHaveBeenCalled();
  session.edit("saved");
  await vi.advanceTimersByTimeAsync(450);
  expect(copy.forget).toHaveBeenCalled();
  expect(sends).not.toHaveBeenCalled();
});
