/** The job tracker's snapshot, read once for Overview, the next step and
 * Career: its own short session, a five minute refresh, and nothing kept once the
 * session ends. */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useHidePrivate } from "../../lib/hide-private";
import { DayLabel, DetailText } from "../workspace/Workspace";
import { dayKey } from "../workspace/format";
import {
  PRIVATE_READER_CAREER_PATH,
  PRIVATE_READER_CAREER_SCOPES,
} from "../../lib/generated/private-reader";
import { createPrivateReaderSession } from "../../lib/private-reader-client";
import { readEditorialCsrf } from "../../lib/editorial-client";
import {
  releasePrivateSession,
  sessionPolicy,
  trackPrivateSession,
} from "../../lib/private-session-store";
import {
  PRIVATE_READER_ROUTES,
  PrivateReaderError,
  exactScope,
  readerGet,
} from "../../lib/private-reader-fetch";
import { readBoundedBytes } from "../../lib/bounded-body";

export type Action = {
  company: string;
  role: string;
  action: string;
  due: string | null;
  practice: string;
};
export type Snapshot = {
  version: "career_v1";
  updatedAt: string;
  day: string;
  submitted: number;
  attention: Action[];
  /** Missed steps, then the ones still ahead, once the reader sends them. */
  upNext?: { overdue: Action[]; upcoming: Action[] };
  tracker: string;
  /** ap-mini can mark a step done right now. */
  canFinish?: boolean;
  /** The Today board's address, once the reader sends one. */
  board?: string;
};

const timeout = 10_000;
const boardAddress = /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{10,60}$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
/** Applications to send in a day. */
export const DAILY_TARGET = 15;

export type ActionRow = Action & { id: string };

/** What the page has while Hide private is on: rows with nothing in them, as
 * many as the tracker ever sends, whatever it sent. */
const COVERED_ROWS: ActionRow[] = ["1", "2", "3"].map((id) => ({
  id,
  company: "Private application, hidden",
  role: "",
  action: "",
  due: null,
  practice: "",
}));

export function DueDay({ day }: { day: string | null }) {
  if (!day) return <DetailText>No date</DetailText>;
  const overdue = day < dayKey(Date.now());
  return (
    <span className="workspace-due" data-overdue={overdue ? "true" : undefined}>
      {overdue && <span className="sr-only">Overdue, </span>}
      <DayLabel day={day} />
    </span>
  );
}

const isAction = (row: Action) =>
  Boolean(row) &&
  typeof row.company === "string" &&
  typeof row.role === "string" &&
  typeof row.action === "string" &&
  typeof row.practice === "string" &&
  (row.due === null || (typeof row.due === "string" && date.test(row.due)));

const isDated = (rows: unknown, limit: number): rows is Action[] =>
  Array.isArray(rows) &&
  rows.length <= limit &&
  rows.every((row) => isAction(row) && row.due !== null);

function parseSnapshot(value: Snapshot): Snapshot {
  if (
    value?.version !== "career_v1" ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    !date.test(value.day) ||
    !Number.isSafeInteger(value.submitted) ||
    value.submitted < 0 ||
    !/^[A-Za-z0-9_-]{20,100}$/.test(value.tracker) ||
    !Array.isArray(value.attention) ||
    value.attention.length > 3 ||
    !value.attention.every(isAction)
  )
    throw new Error("Invalid Career snapshot");
  if (value.canFinish !== undefined && typeof value.canFinish !== "boolean")
    throw new Error("Invalid Career snapshot");
  if (value.board !== undefined && !boardAddress.test(value.board))
    throw new Error("Invalid Career snapshot");
  const { upNext, ...rest } = value;
  // Only Overview reads it, so a bad one never costs Career its tracker.
  return isDated(upNext?.overdue, 3) && isDated(upNext?.upcoming, 5)
    ? { ...rest, upNext }
    : rest;
}

/** The snapshot without one step, for the moment before it is read again. */
function without(snapshot: Snapshot, step: Action): Snapshot {
  const keep = (row: Action) =>
    row.company !== step.company ||
    row.role !== step.role ||
    row.action !== step.action ||
    row.due !== step.due;
  const { attention, upNext } = snapshot;
  return {
    ...snapshot,
    attention: attention.filter(keep),
    ...(upNext && {
      upNext: {
        overdue: upNext.overdue.filter(keep),
        upcoming: upNext.upcoming.filter(keep),
      },
    }),
  };
}

const withIds = (rows: Action[]): ActionRow[] =>
  rows.map((row, index) => ({ ...row, id: `${index}:${JSON.stringify(row)}` }));

/** The rows to draw: the tracker's own, or empty ones while Hide private is
 * on, when nothing is read. Undefined until the snapshot is read. */
export function careerRows(
  snapshot: Snapshot | null,
  covered: boolean,
): ActionRow[] | undefined {
  if (covered) return COVERED_ROWS;
  return snapshot ? withIds(snapshot.attention) : undefined;
}

/** What is ahead, soonest first, and then the rest. A date that has passed
 * often means the chance has too, so it never comes before one still open. */
function aheadFirst(rows: Action[]): ActionRow[] {
  const today = dayKey(Date.now());
  const ahead = ({ due }: Action) => due !== null && due >= today;
  return withIds([...rows.filter(ahead), ...rows.filter((row) => !ahead(row))]);
}

/** The steps the next step card goes through: the tracker's own lists, or
 * its three earliest while the reader does not send both. */
export function nextRows(
  snapshot: Snapshot | null,
  covered: boolean,
): ActionRow[] | undefined {
  if (covered || !snapshot) return careerRows(snapshot, covered);
  const { attention, upNext } = snapshot;
  return aheadFirst(
    upNext ? [...upNext.upcoming, ...upNext.overdue] : attention,
  );
}

export type CareerSnapshot = ReturnType<typeof useOwnSnapshot>;

const Shared = createContext<CareerSnapshot | null>(null);

/** One read for every page that shows the next step, so going from one to
 * another never loads it again. It starts once `wanted` and then stays. */
export function CareerSnapshotProvider({
  enabled,
  wanted,
  marks = false,
  children,
}: {
  enabled: boolean;
  /** Admin may ask ap-mini to mark steps done. */
  marks?: boolean;
  wanted: boolean;
  children: ReactNode;
}) {
  const [started, setStarted] = useState(wanted);
  if (wanted && !started) setStarted(true);
  const snapshot = useOwnSnapshot(enabled && started, marks);
  return <Shared value={snapshot}>{children}</Shared>;
}

/** The app's shared read, or the view's own where it stands alone. */
export function useCareerSnapshot(enabled: boolean): CareerSnapshot {
  const shared = useContext(Shared);
  const own = useOwnSnapshot(enabled && !shared);
  return shared ?? own;
}

function useOwnSnapshot(enabled: boolean, marks = false) {
  const session = useMemo(
    () =>
      createPrivateReaderSession({
        endpoint: PRIVATE_READER_CAREER_PATH,
        fetch: (input, init) => {
          const deadline = AbortSignal.timeout(timeout);
          return globalThis.fetch(input, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([init.signal, deadline])
              : deadline,
          });
        },
        csrf: () => readEditorialCsrf(AbortSignal.timeout(timeout)),
      }),
    [],
  );
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [attempt, setAttempt] = useState(0);
  // Hidden, the tracker is not read and nothing read before is kept.
  const covered = useHidePrivate();
  const live = enabled && !covered;
  /** Kept apart from the snapshot. A credential that runs out
   * would otherwise take the sheet away in the middle of an edit. Google holds that session, not ours. */
  const [links, setLinks] = useState<Pick<Snapshot, "tracker" | "board">>();

  useEffect(() => {
    if (!enabled) return;
    trackPrivateSession(session);
    const stop = session.subscribe(() => {
      const state = session.getState();
      if (state.status !== "cleared") return;
      setSnapshot(null);
      if (state.reason === "denied" || sessionPolicy(session).endedByOwner)
        setLinks(undefined);
      if (state.reason === "expired" || sessionPolicy(session).reopening)
        setStatus("loading");
      else if (state.reason === "denied" || state.reason === "unavailable")
        setStatus("unavailable");
    });
    return () => {
      stop();
      releasePrivateSession(session);
    };
  }, [enabled, session]);

  useEffect(() => {
    if (!live) {
      setSnapshot(null);
      setLinks(undefined);
      setStatus("loading");
      return;
    }
    const controller = new AbortController();
    let pending = false;
    const load = async () => {
      const policy = sessionPolicy(session);
      const state = session.getState();
      if (
        document.hidden ||
        pending ||
        policy.endedByOwner ||
        (state.status === "cleared" && state.reason === "denied")
      )
        return;
      pending = true;
      try {
        if (state.status !== "ready") await session.start();
        if (controller.signal.aborted) return;
        // Opened again in a moment, and read then.
        if (policy.reopening) return;
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(timeout),
        ]);
        const response = await readerGet(
          session,
          PRIVATE_READER_ROUTES.career,
          "raw",
          {
            beforeSend: exactScope(session, PRIVATE_READER_CAREER_SCOPES[0]),
            signal,
          },
        );
        const bytes =
          response.body && (await readBoundedBytes(response.body, 8192));
        if (!bytes) throw new Error("Career overview unavailable");
        const loaded = parseSnapshot(
          JSON.parse(new TextDecoder().decode(bytes)),
        );
        if (
          !controller.signal.aborted &&
          session.getState().status === "ready"
        ) {
          setSnapshot(loaded);
          setLinks((held) =>
            held?.tracker === loaded.tracker && held.board === loaded.board
              ? held
              : { tracker: loaded.tracker, board: loaded.board },
          );
          setStatus("ready");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (
          error instanceof PrivateReaderError &&
          error.failure === "forbidden"
        ) {
          session.deny();
        }
        setStatus("unavailable");
      } finally {
        pending = false;
      }
    };
    let previous = session.getState().status;
    const stop = session.subscribe(() => {
      const state = session.getState().status;
      const reopened = previous === "cleared" && state === "ready";
      previous = state;
      if (reopened) void load();
    });
    void load();
    const visible = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(load, 5 * 60_000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      stop();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [live, session, attempt]);

  const stale =
    snapshot !== null &&
    (status !== "ready" ||
      Date.now() - Date.parse(snapshot.updatedAt) > 15 * 60_000);
  const refresh = () => {
    const state = session.getState();
    if (state.status === "cleared" && state.reason === "denied")
      void session.start();
    setStatus("loading");
    setAttempt((value) => value + 1);
  };
  /** Reads again with what is on screen left as it is. */
  const reread = () => setAttempt((value) => value + 1);
  const drop = (step: Action) => {
    setSnapshot((held) => held && without(held, step));
    reread();
  };
  return {
    snapshot,
    status,
    links,
    stale,
    live,
    covered,
    marks,
    refresh,
    reread,
    drop,
  };
}
