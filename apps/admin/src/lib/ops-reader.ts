import { parseDecision, parseProjects, PROJECT_ID } from "./ops-projects";
import type { PrivateReaderSession } from "./private-reader-client";
import {
  PRIVATE_READER_ROUTES,
  PrivateReaderError,
  exactScope,
  readerGet,
  type BearerSource,
  type DeadlineHold,
} from "./private-reader-fetch";
import {
  PRIVATE_READER_OPS_PATH,
  PRIVATE_READER_OPS_SCOPES,
} from "./generated/private-reader";
import { readBoundedBytes } from "./bounded-body";
import { discardBody } from "./response-body";
import {
  IssuanceTimeoutError,
  ReaderNoReplyError,
  type ReaderHop,
} from "./reader-reach";
import {
  OPS_SAMPLER_STALE_SECONDS,
  OPS_V1_BOUNDS,
  OpsSnapshotError,
  parseOpsSnapshotBytes,
  type OpsSnapshot,
} from "./ops-v1";
import {
  EMPTY_EVENT_LOG,
  OPS_EVENTS_BOUNDS,
  OPS_EVENTS_PAGES_PER_READ,
  OPS_EVENTS_PARALLEL,
  appendOpsEvents,
  opsEventsDrifted,
  opsEventsMoveSnapshot,
  opsEventsPath,
  parseOpsEventsBytes,
  type OpsEventLog,
  type OpsEventsPage,
} from "./ops-events";

/**
 * Browser read path for System's ops_v1 snapshot, modelled on the Data reader.
 *
 * The credential comes from a separate issuance route that carries only
 * `ops:read`; a credential with any other scope is refused before it is sent.
 * The snapshot and its ETag live in memory only (`cache: "no-store"`, no Web
 * Storage) and are dropped on logout, denial or credential expiry. Polling
 * runs every 30 seconds and only while the tab is visible, and a state change
 * or a finished run in the events feed reads the snapshot at once (a 304
 * when nothing moved) rather than waiting for the next poll. The session
 * follows the shared return rule (lib/private-session-store.ts); one it opens
 * again is read at once. The React binding is
 * components/hooks/useOpsStatus.ts.
 *
 * Nothing here runs unless PRIVATE_READER_ENABLED and
 * PRIVATE_READER_OPS_ENABLED are both exactly "true" on the server. The ops
 * flag is set in no deploy yet, and tests use fixtures only.
 */
export const OPS_SNAPSHOT_PATH = PRIVATE_READER_ROUTES.opsSnapshot;
/** The ops issuance route and its one scope come from the pinned System
 * contract (lib/generated/private-reader.ts), which imports nothing, so the
 * client gets them without signing code. */
export const OPS_CREDENTIAL_ENDPOINT = PRIVATE_READER_OPS_PATH;
export const OPS_SCOPE = PRIVATE_READER_OPS_SCOPES[0];
export const OPS_POLL_MS = 30_000;
export const OPS_READ_TIMEOUT_MS = 10_000;
/** The events fallback interval: after an error, after repeated short
 * holds, and with the long-poll off. An empty page is a few bytes. */
export const OPS_EVENTS_POLL_MS = 5_000;
/**
 * Seconds the reader holds each events request (a long-poll): it answers as
 * soon as an event past the cursor exists, and the next request goes out at
 * once. Not yet verified end to end through Tailscale Serve; if Serve cuts
 * holds early, set 10. Null turns the long-poll off (plain 5 s polling).
 */
export const OPS_EVENTS_WAIT_S: number | null = 25;
/** An empty answer faster than this was not held (the reader's wait slots
 * were full, or a proxy cut it): wait this long before asking again. */
export const OPS_EVENTS_SHORT_HOLD_MS = 1_000;
/** This many short holds in a row fall back to OPS_EVENTS_POLL_MS. */
export const OPS_EVENTS_SHORT_HOLDS_FALLBACK = 3;

/** A strong or weak entity tag, bounded, printable ASCII only. */
const ETAG = /^(?:W\/)?"[\x21\x23-\x7e]{0,200}"$/;
const validEtag = (value: string | null) =>
  value !== null && ETAG.test(value) ? value : null;

export type OpsSnapshotRead =
  | { kind: "snapshot"; snapshot: OpsSnapshot; etag: string | null }
  | { kind: "not-modified" };

async function readBounded(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  const type = response.headers.get("content-type")?.toLowerCase() ?? "";
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (
    !type.includes("application/json") ||
    !response.body ||
    declared > maxBytes
  ) {
    discardBody(response);
    throw new OpsSnapshotError();
  }
  const bytes = await readBoundedBytes(response.body, maxBytes);
  if (!bytes) throw new OpsSnapshotError();
  return bytes;
}

type ReadOptions = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Runs a 401's renewal: the controller holds its reader deadline while
   * admin issues the new credential, so a slow issuance is never read as
   * ap-mini's (A-26). */
  renewing?: DeadlineHold;
};

/**
 * One ops:read GET through the shared reader transport, in raw mode: a 401
 * renews once, a credential that is not exactly `ops:read` is refused before
 * every send, and the 200 or 304 Response comes back for the caller's own
 * caps. Any other status throws.
 */
function opsGet(
  session: BearerSource,
  path: string,
  headers: Record<string, string>,
  options: ReadOptions,
): Promise<Response> {
  return readerGet(session, path, "raw", {
    fetch: options.fetch,
    signal: options.signal,
    renewing: options.renewing,
    beforeSend: exactScope(session, OPS_SCOPE),
    headers,
  });
}

/**
 * One conditional snapshot GET. A 304 is only accepted for a request that
 * sent an ETag.
 */
export async function readOpsSnapshot(
  session: BearerSource,
  etag: string | null,
  options: ReadOptions = {},
): Promise<OpsSnapshotRead> {
  const conditional = validEtag(etag);
  const response = await opsGet(
    session,
    OPS_SNAPSHOT_PATH,
    conditional ? { "If-None-Match": conditional } : {},
    options,
  );
  if (response.status === 304) {
    discardBody(response);
    if (!conditional) throw new PrivateReaderError(502, "unavailable");
    return { kind: "not-modified" };
  }
  const snapshot = parseOpsSnapshotBytes(
    await readBounded(response, OPS_V1_BOUNDS.maxBytes),
  );
  if (session.getState().status !== "ready")
    throw new PrivateReaderError(401, "expired");
  return {
    kind: "snapshot",
    snapshot,
    etag: validEtag(response.headers.get("etag")),
  };
}

/** One events page after `after`, oldest first. */
export async function readOpsEvents(
  session: BearerSource,
  after: number,
  options: ReadOptions & { wait?: number | null } = {},
): Promise<OpsEventsPage> {
  const response = await opsGet(
    session,
    opsEventsPath(after, undefined, options.wait ?? null),
    {},
    options,
  );
  if (response.status === 304) {
    discardBody(response);
    throw new PrivateReaderError(502, "unavailable");
  }
  const page = parseOpsEventsBytes(
    await readBounded(response, OPS_EVENTS_BOUNDS.maxBytes),
    after,
  );
  if (session.getState().status !== "ready")
    throw new PrivateReaderError(401, "expired");
  return page;
}

/**
 * `off`: the server flags are not both "true". `unissued`: admin's own
 * credential route failed, so nothing reached ap-mini. `unreachable`: the
 * read got no reply, or an unexpected error; `hop` says which hop the
 * browser can name (lib/reader-reach.ts). `unavailable`: the reader answered
 * 503, it has no valid snapshot. `rejected`: the reader sent a snapshot that
 * breaks the contract. `denied`: the owner gate refused issuance, or the
 * reader answered 403 (no ops:read). `ended`: the private session was
 * closed.
 */
export type OpsConnection =
  | "off"
  | "idle"
  | "connecting"
  | "connected"
  | "unissued"
  | "unreachable"
  | "unavailable"
  | "rejected"
  | "denied"
  | "ended";

export type OpsStatusState = {
  connection: OpsConnection;
  snapshot: OpsSnapshot | null;
  /** When the reader last confirmed the snapshot, by 200 or 304. */
  checkedAt: number | null;
  /** Events read so far, for a view that asked for them; null otherwise. */
  events: OpsEventLog | null;
  /** The last events read failed; what is held is the last good read. */
  eventsStale: boolean;
  /** Last successful complete history read, including an empty response. */
  eventsCheckedAt?: number | null;
  /** Initial event history catch-up; partial history is never presented as ready. */
  eventsInitial: "off" | "pending" | "ready" | "failed" | "incomplete";
  /** While `unreachable`: the hop that failed (lib/reader-reach.ts). */
  hop?: Exclude<ReaderHop, "unissued">;
};

// Browser timers return numbers; Node-backed tests return timer objects.
type Timer = number | ReturnType<typeof setTimeout>;

export type OpsStatusOptions = {
  session: PrivateReaderSession;
  /** The return rule is opening a lapsed session again. */
  reopening?: () => boolean;
  fetch?: typeof fetch;
  isHidden?: () => boolean;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
  pollMs?: number;
  timeoutMs?: number;
  /** Also read the events feed (Activity, Alerts, overview), on its own
   * faster loop. */
  events?: boolean;
  eventsPollMs?: number;
  /** Long-poll seconds; see OPS_EVENTS_WAIT_S. */
  eventsWaitS?: number | null;
};

export function createOpsStatusController(options: OpsStatusOptions) {
  const { session } = options;
  const now = options.now ?? Date.now;
  const isHidden = options.isHidden ?? (() => document.hidden);
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  const pollMs = options.pollMs ?? OPS_POLL_MS;
  const timeoutMs = options.timeoutMs ?? OPS_READ_TIMEOUT_MS;
  const listeners = new Set<() => void>();
  let withEvents = options.events === true;
  let disposed = false;
  const eventsPollMs = options.eventsPollMs ?? OPS_EVENTS_POLL_MS;
  const eventsWait =
    options.eventsWaitS === undefined ? OPS_EVENTS_WAIT_S : options.eventsWaitS;
  let state: OpsStatusState = {
    connection: "idle",
    snapshot: null,
    checkedAt: null,
    events: withEvents ? EMPTY_EVENT_LOG : null,
    eventsStale: false,
    eventsCheckedAt: null,
    eventsInitial: withEvents ? "pending" : "off",
  };
  let etag: string | null = null;
  let timer: Timer | null = null;
  let inflight: AbortController | null = null;
  let running = false;
  /** Forgets a paused snapshot. Apart from `timer`, which a hidden tab clears. */
  let expiry: Timer | null = null;
  let lastAttempt = -Infinity;
  let eventsTimer: Timer | null = null;
  let eventsInflight: AbortController | null = null;
  let eventsRead = false;
  let shortHolds = 0;
  /** A snapshot read is owed as soon as the one in flight settles. */
  let owed = false;

  function set(next: Partial<OpsStatusState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  /** Private data never outlives the credential that read it. */
  function drop(connection: OpsConnection) {
    // Invalidate a buffered history read before resetting its cursor.
    cancelEvents();
    eventsRead = false;
    etag = null;
    set({
      connection,
      snapshot: null,
      checkedAt: null,
      events: withEvents ? EMPTY_EVENT_LOG : null,
      eventsStale: false,
      eventsCheckedAt: null,
      eventsInitial: withEvents ? "pending" : "off",
    });
  }

  function cancelEvents() {
    if (eventsTimer !== null) clearTimer(eventsTimer);
    eventsTimer = null;
    eventsInflight?.abort();
    eventsInflight = null;
  }

  function cancelExpiry() {
    if (expiry !== null) clearTimer(expiry);
    expiry = null;
  }

  function cancel() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    cancelExpiry();
    inflight?.abort();
    inflight = null;
    owed = false;
    cancelEvents();
  }

  function scheduleEvents(delay: number) {
    if (eventsTimer !== null) clearTimer(eventsTimer);
    eventsTimer = null;
    if (!withEvents || !running || isHidden()) return;
    eventsTimer = setTimer(() => void eventsTick(), Math.max(0, delay));
  }

  /** The events loop: one read of every page after the cursor, then the
   * next read after OPS_EVENTS_POLL_MS (or at once when long-polling). The
   * snapshot loop owns opening and renewing the session. */
  async function eventsTick() {
    eventsTimer = null;
    if (!running || isHidden() || eventsInflight) return;
    if (session.getState().status !== "ready") {
      scheduleEvents(eventsPollMs);
      return;
    }
    const controller = new AbortController();
    eventsInflight = controller;
    eventsRead = true;
    // The deadline is for one answer, not for a whole backlog: each answer
    // that arrives starts it again.
    let deadline: Timer | null = null;
    const arm = (extraMs = 0) => {
      if (deadline !== null) clearTimer(deadline);
      deadline = setTimer(() => controller.abort(), timeoutMs + extraMs);
    };
    arm(state.eventsInitial === "ready" ? (eventsWait ?? 0) * 1000 : 0);
    const current = () => eventsInflight === controller && running;
    const began = now();
    let next = eventsWait === null ? eventsPollMs : 0;
    try {
      const { got, moved } = await readEvents(controller.signal, current, arm);
      if (moved) readSnapshotNow();
      if (eventsWait !== null) {
        const short = !got && now() - began < OPS_EVENTS_SHORT_HOLD_MS;
        shortHolds = short ? shortHolds + 1 : 0;
        next = !short
          ? 0
          : shortHolds >= OPS_EVENTS_SHORT_HOLDS_FALLBACK
            ? eventsPollMs
            : OPS_EVENTS_SHORT_HOLD_MS;
      }
    } catch (error) {
      next = eventsPollMs;
      if (!current()) return;
      if (
        error instanceof PrivateReaderError &&
        (error.failure === "forbidden" ||
          (error.failure === "unauthorized" &&
            session.getState().status !== "ready"))
      )
        return stop("denied");
      // Expiry renews through the snapshot loop; anything else is stale.
      set({
        eventsStale: true,
        ...(state.eventsInitial !== "ready"
          ? { eventsInitial: "failed" as const }
          : {}),
      });
    } finally {
      if (deadline !== null) clearTimer(deadline);
      if (eventsInflight === controller) {
        eventsInflight = null;
        scheduleEvents(next);
      }
    }
  }

  /** Admin's own credential issuance, under its own deadline: past it the
   * read fails as "Credential not issued", never as a reader timeout. */
  function issued<T>(start: () => Promise<T>): Promise<T> {
    let limit: Timer | null = null;
    return Promise.race([
      start(),
      new Promise<never>((_, reject) => {
        limit = setTimer(() => reject(new IssuanceTimeoutError()), timeoutMs);
      }),
    ]).finally(() => {
      if (limit !== null) clearTimer(limit);
    });
  }

  function schedule(delay: number) {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!running || isHidden()) return;
    timer = setTimer(() => void tick(), Math.max(0, delay));
  }

  /** A state changed or a run finished: read the snapshot now, with its
   * ETag, instead of at the next poll. System writes the snapshot before it
   * records the events, so the read sees the change. A read already in
   * flight may predate it, so one more follows as soon as it settles. */
  function readSnapshotNow() {
    if (!running || isHidden()) return;
    if (inflight) owed = true;
    else schedule(0);
  }

  async function tick() {
    timer = null;
    if (!running || isHidden() || inflight) return;
    const controller = new AbortController();
    inflight = controller;
    lastAttempt = now();
    let timedOut = false;
    let deadline: Timer | null = null;
    // The reader's deadline runs only while a request to ap-mini is out.
    const arm = () => {
      deadline = setTimer(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    };
    const disarm = () => {
      if (deadline !== null) clearTimer(deadline);
      deadline = null;
    };
    const current = () => inflight === controller && running;
    try {
      if (session.getState().status !== "ready") {
        if (!state.snapshot) set({ connection: "connecting" });
        // Admin's own issuance has its own deadline, and a slow one reads as
        // admin's failure, never as ap-mini's (A-26): the reader's deadline
        // starts only once there is a credential to send.
        const started = await issued(() => session.start());
        if (!current()) return;
        if (started.status !== "ready") {
          if (started.status === "cleared" && started.reason === "denied")
            return stop("denied");
          // Tried again in a moment: still opening, not yet a failure.
          if (options.reopening?.()) {
            if (!state.snapshot) set({ connection: "connecting" });
            return;
          }
          // Admin's own credential route failed; ap-mini was never asked.
          set({ connection: "unissued", hop: undefined });
          return;
        }
      }
      arm();
      const read = await readOpsSnapshot(session, etag, {
        fetch: options.fetch,
        signal: controller.signal,
        renewing: async (renew) => {
          disarm();
          try {
            return await issued(renew);
          } finally {
            arm();
          }
        },
      });
      if (!current()) return;
      if (read.kind === "snapshot") {
        etag = read.etag;
        set({
          connection: "connected",
          snapshot: read.snapshot,
          checkedAt: now(),
          hop: undefined,
        });
      } else set({ connection: "connected", checkedAt: now(), hop: undefined });
      // The first events read follows the first snapshot, on its own loop.
      if (withEvents && !eventsRead && !eventsInflight) void eventsTick();
    } catch (error) {
      if (!current()) return;
      // Admin's issuance gave no credential in time; ap-mini was not asked.
      if (error instanceof IssuanceTimeoutError)
        set({ connection: "unissued", hop: undefined });
      else if (error instanceof OpsSnapshotError) drop("rejected");
      else if (
        error instanceof PrivateReaderError &&
        (error.failure === "forbidden" ||
          (error.failure === "unauthorized" &&
            session.getState().status !== "ready"))
      )
        return stop("denied");
      else if (
        error instanceof PrivateReaderError &&
        error.failure === "expired"
      )
        drop("connecting");
      // The reader answered but holds no valid snapshot (missing, over
      // 64 KB or not ops_v1). The last snapshot stays, aging honestly.
      else if (error instanceof PrivateReaderError && error.status === 503)
        set({ connection: "unavailable" });
      // No reply, or an unexpected answer: keep the last snapshot, marked as
      // not current, with the hop that failed. A missed deadline does not
      // establish that ap-mini is offline.
      else
        set({
          connection: "unreachable",
          hop: timedOut
            ? "timeout"
            : error instanceof ReaderNoReplyError
              ? error.hop
              : "reader",
        });
    } finally {
      disarm();
      if (inflight === controller) {
        inflight = null;
        schedule(owed ? 0 : pollMs);
        owed = false;
      }
    }
  }

  /** Initial history is buffered until catch-up settles; subsequent live
   * pages publish as they arrive. A failure keeps the last valid cursor,
   * while a page that breaks the contract clears history and starts over. */
  /** Returns whether any event arrived, and whether one moved the snapshot
   * after the first read (the first read's backlog is history the snapshot
   * already shows). Only the first page waits; later pages of a backlog
   * answer at once.
   *
   * The feed only pages forward from a seq, oldest first, so 35 days read one
   * page after another took tens of seconds over a tailnet and the pages drew
   * whatever had arrived. A full page says a backlog follows. `limit` seqs
   * hold at most `limit` events, so requests spaced `limit` seqs apart can go
   * out together and miss nothing. */
  async function readEvents(
    signal: AbortSignal,
    current: () => boolean,
    answered: () => void,
  ): Promise<{ got: boolean; moved: boolean }> {
    let got = false;
    let moved = false;
    const initial = state.eventsInitial !== "ready";
    let log = state.events ?? EMPTY_EVENT_LOG;
    let stale = false;
    const publish = (phase: OpsStatusState["eventsInitial"]) =>
      set({
        events: log,
        eventsStale: stale,
        eventsInitial: phase,
        ...(phase === "ready" && !stale ? { eventsCheckedAt: now() } : {}),
      });
    const result = () => ({ got, moved });
    const ask = (after: number, wait: number | null) => {
      const read = readOpsEvents(session, after, {
        fetch: options.fetch,
        signal,
        wait,
      });
      // One that is never awaited (an earlier page ended the read) must not
      // surface as an unhandled rejection.
      read.catch(() => undefined);
      return { after, read };
    };
    const limit = OPS_EVENTS_BOUNDS.maxLimit;
    let ahead: ReturnType<typeof ask>[] = [];
    let backlog = false;
    for (let page = 0; page < OPS_EVENTS_PAGES_PER_READ; page++) {
      if (!ahead.length)
        ahead = Array.from(
          { length: backlog ? OPS_EVENTS_PARALLEL : 1 },
          (_, index) =>
            ask(
              log.cursor + index * limit,
              page === 0 && !initial ? eventsWait : null,
            ),
        );
      const asked = ahead.shift()!;
      let read: OpsEventsPage;
      try {
        read = await asked.read;
      } catch (error) {
        if (!current()) return result();
        if (error instanceof OpsSnapshotError) {
          log = EMPTY_EVENT_LOG;
          stale = true;
          publish("failed");
          return result();
        }
        // Credential failures end or renew the session, as for the snapshot.
        if (
          error instanceof PrivateReaderError &&
          ["forbidden", "unauthorized", "expired"].includes(error.failure)
        )
          throw error;
        // Anything else leaves the snapshot alone: events are marked stale.
        stale = true;
        publish(initial ? "failed" : "ready");
        return result();
      }
      if (!current()) return result();
      answered();
      backlog = read.items.length + read.skipped >= limit;
      // Seqs have gaps, so a page can reach into the next one's.
      const overlaps = asked.after < log.cursor;
      if (overlaps && read.skipped > 0) {
        // Its unreadable items may be counted already: read on from the
        // cursor instead.
        ahead = [];
        backlog = false;
        continue;
      }
      if (overlaps)
        read = {
          ...read,
          items: read.items.filter((event) => event.seq > log.cursor),
        };
      got ||= read.items.length > 0;
      moved ||= log.cursor > 0 && opsEventsMoveSnapshot(read.items);
      log = appendOpsEvents(
        log,
        read.items,
        read.unknownFields,
        read.lastSeq,
        read.skipped,
      );
      // Preserve evidence of drift anywhere in an initial backlog, rather
      // than allowing its final readable page to erase it.
      const drifted = opsEventsDrifted(
        read.skipped,
        read.items.length + read.skipped,
      );
      stale = initial ? stale || drifted : drifted;
      if (read.nextAfter === null) {
        publish(initial && stale ? "failed" : "ready");
        return result();
      }
      if (!initial) publish("incomplete");
    }
    // Preserve the cursor for the next bounded read, and make the partial
    // result explicit instead of declaring the initial history complete.
    stale = true;
    publish("incomplete");
    return result();
  }

  function stop(connection: OpsConnection) {
    running = false;
    eventsRead = false;
    cancel();
    drop(connection);
  }

  // Logout, denial and expiry clear the snapshot along with the credential.
  // A lapsed session the return rule opened again is read at once.
  const unsubscribe = session.subscribe(() => {
    const next = session.getState();
    if (next.status === "ready") {
      if (running && !inflight && state.connection === "connecting")
        schedule(0);
      return;
    }
    if (next.status !== "cleared") return;
    if (next.reason === "logout") stop("ended");
    else if (next.reason === "denied") stop("denied");
    else if (next.reason === "expired") {
      // Nothing may wait on a credential that is gone; the events loop
      // starts again after the next snapshot.
      cancelEvents();
      eventsRead = false;
      drop("connecting");
    } else if (
      running &&
      !inflight &&
      state.connection === "connecting" &&
      !options.reopening?.()
    )
      set({ connection: "unissued", hop: undefined });
  });

  /** A single owner request, outside the polling loop. No reminder is claimed. */
  async function projectRead(signal: AbortSignal, id?: string) {
    if (id !== undefined && !PROJECT_ID.test(id))
      throw new PrivateReaderError(400);
    const path =
      PRIVATE_READER_ROUTES.opsProjects + (id ? "/" + id + "/decision" : "");
    const deadline = AbortSignal.any([
      signal,
      AbortSignal.timeout(id ? 20_000 : timeoutMs),
    ]);
    deadline.throwIfAborted();
    const response = await opsGet(
      session,
      path,
      {},
      { fetch: options.fetch, signal: deadline },
    );
    const bytes = await readBounded(response, id ? 4096 : 65536);
    deadline.throwIfAborted();
    if (disposed || session.getState().status !== "ready")
      throw new PrivateReaderError(401, "expired");
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  }

  return {
    getState: () => state,
    async projects(signal: AbortSignal) {
      return parseProjects(await projectRead(signal));
    },
    async decision(id: string, signal: AbortSignal) {
      return parseDecision(await projectRead(signal, id), id);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Starts polling. Also the owner's "Try again". */
    start() {
      if (disposed) return;
      running = true;
      cancelExpiry();
      if (!inflight) schedule(0);
      if (eventsRead && !eventsInflight) scheduleEvents(0);
    },
    /** Stops reading while no page shows it, and keeps the session and what
     * it read for the next start, until that is too old to show as current.
     * The session stays open. */
    pause() {
      if (disposed) return;
      running = false;
      cancel();
      expiry = setTimer(() => {
        expiry = null;
        if (state.connection === "connected") drop("connecting");
      }, OPS_SAMPLER_STALE_SECONDS * 1000);
    },
    retryEvents() {
      if (disposed || !running || !eventsRead) return;
      cancelEvents();
      scheduleEvents(0);
    },
    /** Pauses on hide; on show, reads now if the last read is due. */
    visibilityChanged() {
      if (disposed) return;
      if (isHidden()) {
        if (timer !== null) clearTimer(timer);
        timer = null;
        inflight?.abort();
        inflight = null;
        cancelEvents();
        return;
      }
      if (!running) return;
      // Events are the latency-sensitive read: fetch them at once.
      if (eventsRead) scheduleEvents(0);
      if (!inflight) schedule(lastAttempt + pollMs - now());
    },
    /** Ends the private session and forgets everything it read. */
    end() {
      session.logout();
      stop("ended");
    },
    /** Event polling follows current consumer demand, using the same session. */
    setEventsEnabled(enabled: boolean) {
      if (disposed || withEvents === enabled) return;
      withEvents = enabled;
      cancelEvents();
      eventsRead = false;
      shortHolds = 0;
      set({
        events: enabled ? EMPTY_EVENT_LOG : null,
        eventsStale: false,
        eventsCheckedAt: null,
        eventsInitial: enabled ? "pending" : "off",
      });
      if (enabled) scheduleEvents(0);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      stop("ended");
      listeners.clear();
    },
  };
}

export type OpsStatusController = ReturnType<typeof createOpsStatusController>;
