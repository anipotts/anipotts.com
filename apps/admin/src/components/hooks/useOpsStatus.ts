import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPrivateReaderSession } from "../../lib/private-reader-client";
import {
  OPS_CREDENTIAL_ENDPOINT,
  createOpsStatusController,
  type OpsStatusController,
  type OpsStatusState,
} from "../../lib/ops-reader";
import { readEditorialCsrf } from "../../lib/editorial-client";
import {
  releasePrivateSession,
  trackPrivateSession,
} from "../../lib/private-session-store";

const OFF: OpsStatusState = Object.freeze({
  connection: "off",
  snapshot: null,
  checkedAt: null,
  events: null,
  eventsStale: false,
  eventsInitial: "off",
}) as OpsStatusState;
const offStore = {
  getState: () => OFF,
  subscribe: () => () => undefined,
};
/** The server render of an enabled page: the controller's own starting
 * state, so hydration matches without creating a session on the server. */
const IDLE: OpsStatusState = Object.freeze({ ...OFF, connection: "idle" });
const idleStore = {
  getState: () => IDLE,
  subscribe: () => () => undefined,
};

type OpsLease = {
  controller: OpsStatusController;
  events: (enabled: boolean) => void;
  release: () => void;
};
type OwnedOps = {
  controller: OpsStatusController;
  consumers: number;
  events: number;
  retire: () => void;
};
let shared: OwnedOps | null = null;
/** Mounted apps keeping the session across their page changes. */
let holds = 0;

/** The events feed follows the views that read it. Held between pages, it
 * keeps what it has read, so Activity does not start over after Sources. */
function syncEvents(entry: OwnedOps) {
  if (entry.events > 0) entry.controller.setEventsEnabled(true);
  else if (holds === 0) entry.controller.setEventsEnabled(false);
}

/** Keeps the document's one ops session, and what it read, while the app is
 * mounted: moving from Status to Career and back opens no new session. It
 * opens none itself, and nothing is read while no page shows it. */
export function useHoldOpsSession(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    holds++;
    return () => {
      holds--;
      if (holds > 0 || !shared) return;
      if (shared.consumers > 0) return syncEvents(shared);
      const entry = shared;
      shared = null;
      entry.retire();
    };
  }, [active]);
}

/** One browser-document controller, created only by committed consumers. */
function acquireOps(events: boolean): OpsLease {
  if (!shared) {
    const session = createPrivateReaderSession({
      fetch: (...args) => globalThis.fetch(...args),
      csrf: readEditorialCsrf,
      endpoint: OPS_CREDENTIAL_ENDPOINT,
    });
    const policy = trackPrivateSession(session);
    const controller = createOpsStatusController({
      session,
      reopening: () => policy.reopening,
    });
    const visibility = () => controller.visibilityChanged();
    const hide = () => controller.end();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    shared = {
      controller,
      consumers: 0,
      events: 0,
      retire() {
        document.removeEventListener("visibilitychange", visibility);
        window.removeEventListener("pagehide", hide);
        controller.dispose();
        releasePrivateSession(session);
      },
    };
  }
  const entry = shared;
  entry.consumers++;
  if (events) entry.events++;
  syncEvents(entry);
  if (entry.consumers === 1) entry.controller.start();
  let active = true;
  let wantsEvents = events;
  return {
    controller: entry.controller,
    events(enabled) {
      if (!active || wantsEvents === enabled) return;
      entry.events += enabled ? 1 : -1;
      wantsEvents = enabled;
      syncEvents(entry);
    },
    release() {
      if (!active) return;
      active = false;
      entry.consumers--;
      if (wantsEvents) entry.events--;
      if (entry.consumers > 0) syncEvents(entry);
      else if (holds > 0) entry.controller.pause();
      else {
        if (shared === entry) shared = null;
        entry.retire();
      }
    },
  };
}

/**
 * The Observability binding for lib/ops-reader.ts. With the reader off,
 * nothing is created and no request is made. Otherwise polling starts on
 * mount and follows tab visibility, a session that lapsed opens again when the
 * page is back, and it ends on page hide (bfcache) and unmount.
 */
export function useOpsStatus({
  enabled,
  controller: injected,
  events = false,
}: {
  enabled: boolean;
  controller?: OpsStatusController;
  /** Also read the events feed. */
  events?: boolean;
}): { state: OpsStatusState; controller: OpsStatusController | null } {
  const [controller, setController] = useState<OpsStatusController | null>(
    // A held session is shown on the first draw, so a page never flashes its
    // loading shape. There is none on the server or while hydrating.
    () => (enabled && !injected ? (shared?.controller ?? null) : null),
  );
  const lease = useRef<OpsLease | null>(null);
  useEffect(() => {
    if (!enabled) {
      setController(null);
      return;
    }
    if (injected) {
      // An injected controller has an external owner; release only our listeners.
      const visibility = () => injected.visibilityChanged();
      const hide = () => injected.end();
      document.addEventListener("visibilitychange", visibility);
      window.addEventListener("pagehide", hide);
      injected.start();
      setController(injected);
      return () => {
        document.removeEventListener("visibilitychange", visibility);
        window.removeEventListener("pagehide", hide);
      };
    }
    const owned = acquireOps(events);
    lease.current = owned;
    setController(owned.controller);
    return () => {
      lease.current = null;
      owned.release();
    };
  }, [enabled, injected]);
  useEffect(() => lease.current?.events(events), [events]);
  const store = enabled ? (controller ?? idleStore) : offStore;
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  return { state, controller };
}
