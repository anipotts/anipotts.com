import { watchProtectedSession } from "./protected-admin-json";
import {
  createPrivateReaderSession,
  type PrivateReaderSession,
} from "./private-reader-client";
import { readEditorialCsrf } from "./editorial-client";

/**
 * The page's one private Data session, kept in module memory so every view in
 * this document (the overview's recent records, Records, a record, Sources)
 * shares it across in-app navigation. Nothing is stored: a real document load
 * starts with no session, and logout, expiry, denial and page hide clear it.
 *
 * Return rule: the session never asks to be unlocked. A credential lasts about
 * a minute and a phone stops the page's timers, so one that ran out while the
 * page was away is issued again when the owner comes back, and one that ran
 * out on screen at once. Every issue passes the live Access gate, so an ended
 * sign-in still stops here. The ops session (components/hooks/useOpsStatus.ts)
 * is its own session under the same rule, through `trackPrivateSession`.
 */

/** A phone's network can be a moment behind its screen, so a session that was
 * open tries again after these waits before a page says it cannot be. */
export const REOPEN_WAITS_MS = [1_000, 3_000] as const;

export type SessionPolicy = {
  /** Signing out or leaving the page ended the session; only an explicit
   * open starts it again. */
  endedByOwner: boolean;
  /** An open session lapsed and is being opened again, now or once the page
   * is back on screen: pages show their loading layout, never a notice. */
  reopening: boolean;
};

type Tracked = {
  session: PrivateReaderSession;
  policy: SessionPolicy;
  stop: () => void;
};

const tracked = new WeakMap<PrivateReaderSession, Tracked>();
let shared: PrivateReaderSession | null = null;

type Clock = {
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

/**
 * Applies the return rule and page hide to a session, once. Returns its
 * policy flags. Tests pass their own session and clock.
 */
export function trackPrivateSession(
  session: PrivateReaderSession,
  clock: Clock = {},
): SessionPolicy {
  const existing = tracked.get(session);
  if (existing) return existing.policy;
  const setTimer =
    clock.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer =
    clock.clearTimer ??
    ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const policy: SessionPolicy = { endedByOwner: false, reopening: false };
  let timer: unknown = null;
  let tries = 0;
  let wasOpen = session.getState().status === "ready";
  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const reopen = () => {
    cancel();
    if (policy.endedByOwner || !policy.reopening || document.hidden) return;
    void session.start();
  };
  const unsubscribe = session.subscribe(() => {
    const state = session.getState();
    if (state.status === "ready") {
      cancel();
      wasOpen = true;
      policy.reopening = false;
      return;
    }
    if (state.status !== "cleared") return;
    const lapsed = state.reason === "expired" || state.reason === "unavailable";
    if (policy.endedByOwner || !lapsed) {
      cancel();
      wasOpen = false;
      policy.reopening = false;
      return;
    }
    if (wasOpen) {
      wasOpen = false;
      policy.reopening = true;
      tries = 0;
    }
    if (!policy.reopening || document.hidden) return;
    if (state.reason === "expired") return reopen();
    const wait = REOPEN_WAITS_MS[tries++];
    if (wait === undefined) {
      policy.reopening = false;
      return;
    }
    cancel();
    timer = setTimer(reopen, wait);
  });
  /** Back on screen, or back online. */
  const back = () => {
    if (policy.endedByOwner || document.hidden) return;
    // A phone's timers were stopped, so nothing has noticed the expiry yet.
    session.bearer();
    const state = session.getState();
    if (
      state.status !== "cleared" ||
      (state.reason !== "expired" && state.reason !== "unavailable")
    )
      return;
    policy.reopening = true;
    tries = 0;
    reopen();
  };
  // bfcache would otherwise keep private records in a restored page. The
  // document reloads when it is restored (lib/admin-document-bootstrap.ts).
  const hide = () => {
    policy.endedByOwner = true;
    session.logout();
  };
  const stopWatching = watchProtectedSession(hide);
  document.addEventListener("visibilitychange", back);
  window.addEventListener("online", back);
  window.addEventListener("pagehide", hide);
  const stop = () => {
    policy.endedByOwner = true;
    policy.reopening = false;
    cancel();
    unsubscribe();
    stopWatching();
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("online", back);
    window.removeEventListener("pagehide", hide);
  };
  tracked.set(session, { session, policy, stop });
  return policy;
}

/** Retires an owned session; an abandoned policy cannot reopen it. */
export function releasePrivateSession(session: PrivateReaderSession): void {
  const entry = tracked.get(session);
  if (entry) {
    entry.stop();
    tracked.delete(session);
  }
  session.logout();
}

/** The document's shared session, created on first use. */
export function sharedPrivateSession(): PrivateReaderSession {
  if (!shared) {
    shared = createPrivateReaderSession({
      fetch: (...args) => globalThis.fetch(...args),
      csrf: readEditorialCsrf,
    });
    trackPrivateSession(shared);
  }
  return shared;
}

/** Policy flags for a tracked session. */
export function sessionPolicy(session: PrivateReaderSession): SessionPolicy {
  return tracked.get(session)?.policy ?? trackPrivateSession(session);
}
