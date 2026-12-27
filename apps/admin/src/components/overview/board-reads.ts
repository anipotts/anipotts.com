import { useEffect, useState } from "react";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import { subscribeHidePrivate } from "../../lib/hide-private";

/** What a tile's values belong to: the session that read them. */
export type BoardOwner = Pick<PrivateReaderSession, "getState" | "subscribe">;

/** Something a tile reads, and whether it has to be read again on return. */
type Kept = { value: unknown; at: number };
const FRESH_MS = 60_000;

/** What the tiles read, in memory for as long as the session that read it, so
 * coming back to the board shows it at once. A session that closes and the
 * Hide private switch both empty it. */
const kept = new WeakMap<BoardOwner, Map<string, Kept>>();

function keptBy(session: BoardOwner): Map<string, Kept> {
  let values = kept.get(session);
  if (!values) {
    const held = new Map<string, Kept>();
    session.subscribe(() => {
      if (session.getState().status !== "ready") held.clear();
    });
    subscribeHidePrivate(() => held.clear());
    kept.set(session, held);
    values = held;
  }
  return values;
}

export type BoardRead<T> =
  | { status: "loading"; value?: undefined }
  | { status: "failed"; value?: undefined }
  | { status: "ready"; value: T };

const LOADING = { status: "loading" } as const;
const FAILED = { status: "failed" } as const;

/**
 * One tile's read. `session` is null until it may start: while its session is
 * opening, private content is hidden, or a read it waits its turn behind has
 * not settled. `read` returns undefined when a newer read replaced it.
 */
export function useBoardRead<T>(
  session: BoardOwner | null,
  name: string,
  read: (signal: AbortSignal) => Promise<T | undefined>,
): BoardRead<T> {
  const [result, setResult] = useState<{
    session: BoardOwner;
    read: BoardRead<T>;
  } | null>(null);
  useEffect(() => {
    if (!session) return setResult(null);
    const values = keptBy(session);
    const held = values.get(name);
    if (held) {
      setResult({
        session,
        read: { status: "ready", value: held.value as T },
      });
      if (Date.now() - held.at < FRESH_MS) return;
    }
    const controller = new AbortController();
    read(controller.signal).then(
      (value) => {
        if (controller.signal.aborted || value === undefined) return;
        values.set(name, { value, at: Date.now() });
        setResult({ session, read: { status: "ready", value } });
      },
      () => {
        if (!controller.signal.aborted && !held)
          setResult({ session, read: FAILED });
      },
    );
    return () => controller.abort();
    // `read` is made from the session, and only a new one asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, name]);
  if (!session) return LOADING;
  if (result?.session === session) return result.read;
  // The first draw after a return already has what was kept.
  const held = kept.get(session)?.get(name);
  return held ? { status: "ready", value: held.value as T } : LOADING;
}
