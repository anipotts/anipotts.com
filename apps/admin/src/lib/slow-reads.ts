import type { PrivateReaderSession } from "./private-reader-client";
import type { DeadlineHold } from "./private-reader-fetch";
import { subscribeHidePrivate } from "./hide-private";
import { ReaderNoReplyError } from "./reader-reach";

/**
 * Reads that missed their deadline and are still running on ap-mini.
 *
 * Cancelling a request does not stop the reader's work, so trying again used
 * to start the same search a second time beside the first. A read that misses
 * its deadline is kept here instead, and the same read made again waits on it.
 * Answers stay in memory only, go out once, and are dropped when the session
 * closes, when "Hide private" is switched, or after SLOW_READ_LIFE_MS.
 */
export const SLOW_READ_LIFE_MS = 90_000;

/** The view waiting on a read: its deadline, and how to pause it. */
type Waiter = { signal: AbortSignal; hold?: DeadlineHold };
type SlowRead = {
  answer: Promise<unknown>;
  join: (waiter: Waiter) => void;
  stop: () => void;
};
type Session = Pick<PrivateReaderSession, "getState"> &
  Partial<Pick<PrivateReaderSession, "subscribe">>;

/** Per session, since each view of a session makes its own reader. */
const slowReads = new WeakMap<Session, Map<string, SlowRead>>();

function slowReadsOf(session: Session): Map<string, SlowRead> {
  const known = slowReads.get(session);
  if (known) return known;
  const reads = new Map<string, SlowRead>();
  slowReads.set(session, reads);
  session.subscribe?.(() => {
    if (session.getState().status === "ready") return;
    for (const read of [...reads.values()]) read.stop();
  });
  return reads;
}

/**
 * Runs `send`, or waits on the same read if it is already running late.
 * `signal` aborts with a timeout ReaderNoReplyError when the deadline passes;
 * any other abort means the view has moved on, and cancels the request.
 * `send` runs a credential renewal through `renewing`, which holds the
 * deadline of whichever try is waiting then.
 */
export async function readOnce(
  session: Session,
  path: string,
  waiter: Waiter,
  send: (signal: AbortSignal, renewing: DeadlineHold) => Promise<unknown>,
): Promise<unknown> {
  const { signal } = waiter;
  const reads = slowReadsOf(session);
  const running = reads.get(path);
  if (running) {
    running.join(waiter);
    const answer = await running.answer;
    // A wait that has ended leaves the answer for the next try.
    if (!signal.aborted) running.stop();
    return answer;
  }
  const request = new AbortController();
  let waiting = waiter;
  const answer = send(request.signal, (work) =>
    waiting.hold && !waiting.signal.aborted ? waiting.hold(work) : work(),
  );
  const onAbort = () => {
    const late =
      signal.reason instanceof ReaderNoReplyError &&
      signal.reason.hop === "timeout";
    if (!late || reads.has(path) || session.getState().status !== "ready") {
      request.abort();
      return;
    }
    const stop = () => {
      clearTimeout(life);
      unsubscribe();
      if (reads.get(path) === read) reads.delete(path);
      request.abort();
    };
    const life = setTimeout(stop, SLOW_READ_LIFE_MS);
    const unsubscribe = subscribeHidePrivate(stop);
    const read: SlowRead = {
      answer,
      join: (next) => {
        waiting = next;
      },
      stop,
    };
    reads.set(path, read);
    answer.catch(stop);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await answer;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
