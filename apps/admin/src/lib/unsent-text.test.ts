// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DraftSession } from "./draft-session";
import { UnsentTextCopy, unsentTextPrefix } from "./unsent-text";

const record = { kind: "writing", id: "synthetic" } as const;
const kept = () =>
  JSON.parse(
    localStorage.getItem(`${unsentTextPrefix}writing:synthetic`) ?? "null",
  ) as { source: string; revision: number } | null;

let detach: (() => void) | undefined;
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  detach?.();
  detach = undefined;
  vi.useRealTimers();
});
function open(answer: () => Promise<unknown>) {
  const session = new DraftSession(() => {});
  detach = session.attach();
  session.open(
    { source: "saved", revision: 3, discarded: false },
    answer as never,
    new UnsentTextCopy(record),
  );
  session.buffers.body.current = () => session.edit("typed");
  session.typed();
  return session;
}
const never = () => new Promise<never>(() => {});

it("holds typing in the browser until the save lands", async () => {
  let land: (answer: unknown) => void = () => {};
  open(() => new Promise((resolve) => (land = resolve)));
  await vi.advanceTimersByTimeAsync(400);
  expect(kept()).toMatchObject({ source: "typed", revision: 3 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(kept()?.source).toBe("typed");
  land({ ok: true, draft: { source: "typed", revision: 4 } });
  await vi.advanceTimersByTimeAsync(0);
  expect(kept()).toBeNull();
});

it("holds the last words when the session ends or the page goes away", () => {
  const session = open(never);
  session.close({ keepText: true });
  expect(kept()?.source).toBe("typed");
  localStorage.clear();
  open(never);
  detach!();
  detach = undefined;
  expect(kept()?.source).toBe("typed");
});

it("drops them on sign out", async () => {
  const session = open(never);
  await vi.advanceTimersByTimeAsync(400);
  session.close({ keepText: false });
  await vi.advanceTimersByTimeAsync(5000);
  expect(kept()).toBeNull();
});

it("finds a copy, drops an old one, and leaves another tab's alone", () => {
  const day = 24 * 60 * 60 * 1000;
  const mine = new UnsentTextCopy(record);
  mine.keep({ source: "mine", revision: 1 }, 0);
  expect(new UnsentTextCopy(record).find(13 * day)?.source).toBe("mine");
  new UnsentTextCopy(record).keep({ source: "theirs", revision: 1 }, day);
  mine.forget();
  expect(kept()?.source).toBe("theirs");
  expect(new UnsentTextCopy(record).find(16 * day)).toBeNull();
  expect(kept()).toBeNull();
});

it("works in a browser that refuses storage", () => {
  const refused = new UnsentTextCopy(record, () => {
    throw new Error("denied");
  });
  refused.keep({ source: "typed", revision: 1 });
  refused.forget();
  expect(refused.find()).toBeNull();
});
