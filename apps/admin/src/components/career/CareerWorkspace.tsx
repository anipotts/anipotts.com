import { useEffect, useMemo, useState } from "react";
import { BuildingsIcon, ClockIcon } from "@phosphor-icons/react";
import { VStack } from "@astryxdesign/core/VStack";
import { Button } from "@astryxdesign/core/Button";
import {
  DataTable,
  DayLabel,
  DefinitionList,
  DetailText,
  InlineNotice,
  LoadingSkeleton,
  RelativeTime,
  RowTitle,
  StateNotice,
  WorkspacePage,
  WorkspaceSection,
  HiddenBadge,
  PartDown,
  Withheld,
  type Column,
} from "../workspace/Workspace";
import { TrackerFrame, useTrackerRoom } from "./TrackerFrame";
import { useHidePrivate } from "../../lib/hide-private";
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

type Action = {
  company: string;
  role: string;
  action: string;
  due: string | null;
  practice: string;
};
type Snapshot = {
  version: "career_v1";
  updatedAt: string;
  day: string;
  submitted: number;
  attention: Action[];
  tracker: string;
  /** The Today board's address, once the reader sends one. */
  board?: string;
};

const timeout = 10_000;
const boardAddress = /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{10,60}$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
/** Applications to send in a day. */
const DAILY_TARGET = 15;

type ActionRow = Action & { id: string };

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

function DueDay({ day }: { day: string | null }) {
  if (!day) return <DetailText>No date</DetailText>;
  const overdue = day < dayKey(Date.now());
  return (
    <span className="workspace-due" data-overdue={overdue ? "true" : undefined}>
      {overdue && <span className="sr-only">Overdue, </span>}
      <DayLabel day={day} />
    </span>
  );
}

const actionColumns = (covered: boolean): Column<ActionRow>[] => [
  {
    key: "company",
    header: "Company",
    priority: 0,
    render: (row) => (
      <RowTitle
        icon={BuildingsIcon}
        kind="Application"
        title={row.company}
        withheld={covered}
        mobile={
          covered ? (
            <Withheld size="line" />
          ) : (
            <DetailText lines={2}>
              {row.role ? `${row.role}, ${row.action}` : row.action}
            </DetailText>
          )
        }
      />
    ),
  },
  {
    key: "role",
    header: "Role",
    width: 180,
    priority: 2,
    render: (row) =>
      covered ? (
        <Withheld size="date" />
      ) : (
        <DetailText>{row.role || "Not recorded"}</DetailText>
      ),
  },
  {
    key: "action",
    header: "Next step",
    priority: 3,
    share: 0.5,
    render: (row) =>
      covered ? (
        <Withheld size="note" />
      ) : (
        <DetailText lines={2}>{row.action}</DetailText>
      ),
  },
  {
    key: "due",
    header: "Due",
    width: 132,
    priority: 1,
    render: (row) =>
      covered ? <Withheld size="date" /> : <DueDay day={row.due} />,
  },
];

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
    !value.attention.every(
      (row) =>
        row &&
        typeof row.company === "string" &&
        typeof row.role === "string" &&
        typeof row.action === "string" &&
        typeof row.practice === "string" &&
        (row.due === null ||
          (typeof row.due === "string" && date.test(row.due))),
    )
  )
    throw new Error("Invalid Career snapshot");
  if (value.board !== undefined && !boardAddress.test(value.board))
    throw new Error("Invalid Career snapshot");
  return value;
}

export function CareerWorkspace({ enabled }: { enabled: boolean }) {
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
  const [refresh, setRefresh] = useState(0);
  // Hidden, the tracker is not read and nothing read before is kept.
  const covered = useHidePrivate();
  const live = enabled && !covered;
  /** Kept apart from the snapshot. Work inside the spreadsheet's frame is
   * invisible to this page, so the idle rule would otherwise take the sheet
   * away in the middle of an edit. Google holds that session, not ours. */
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
      if (state.reason === "denied" || state.reason === "unavailable")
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
        policy.idle ||
        (state.status === "cleared" && state.reason === "denied")
      )
        return;
      pending = true;
      try {
        if (state.status !== "ready") await session.start();
        if (controller.signal.aborted) return;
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
  }, [live, session, refresh]);

  const room = useTrackerRoom();
  const columns = actionColumns(covered);
  const stale =
    snapshot &&
    (status !== "ready" ||
      Date.now() - Date.parse(snapshot.updatedAt) > 15 * 60_000);
  const tracker =
    links && !covered
      ? `https://docs.google.com/spreadsheets/d/${links.tracker}/edit`
      : null;
  const board = !covered && links?.board;
  const boardLink = board && (
    <Button
      label="Today board"
      href={board}
      target="_blank"
      rel="noopener noreferrer"
    />
  );

  // The spreadsheet itself, wherever it fits. It opens on its own summary, so
  // nothing here repeats it.
  if (enabled && room && (links || status === "loading"))
    return (
      <WorkspacePage
        title="Career"
        fill
        badge={<HiddenBadge />}
        actions={
          tracker && (
            <>
              {boardLink}
              <Button
                label="Open in Sheets"
                href={tracker}
                target="_blank"
                rel="noopener noreferrer"
              />
            </>
          )
        }
      >
        <TrackerFrame tracker={tracker} covered={covered} />
      </WorkspacePage>
    );

  const rows =
    covered && enabled
      ? COVERED_ROWS
      : snapshot?.attention.map((row) => ({
          ...row,
          id: JSON.stringify(row),
        }));

  return (
    <WorkspacePage
      title="Career"
      badge={<HiddenBadge />}
      meta={
        snapshot && (
          <>
            Updated <RelativeTime value={snapshot.updatedAt} />
          </>
        )
      }
      actions={
        live && (
          <>
            <Button
              label="Refresh"
              onClick={() => {
                const state = session.getState();
                if (state.status === "cleared" && state.reason === "denied") {
                  void session.start();
                }
                setStatus("loading");
                setRefresh((value) => value + 1);
              }}
            />
            {tracker && (
              <Button
                label="Open tracker"
                href={`${tracker}#gid=26031203`}
                target="_blank"
                rel="noopener noreferrer"
              />
            )}
          </>
        )
      }
    >
      <VStack gap={8}>
        {stale && (
          <InlineNotice
            tone="warning"
            icon={ClockIcon}
            title="These details may be out of date"
          />
        )}
        <WorkspaceSection title="Due" actions={boardLink}>
          {rows?.length ? (
            <DataTable
              rows={rows}
              columns={columns}
              rowKey="id"
              tableId="career-actions"
              phoneDetails
              label="Career actions due"
              noun={["action", "actions"]}
            />
          ) : rows ? (
            <StateNotice kind="empty" title="No actions due" />
          ) : !enabled ? (
            <StateNotice
              kind="not-connected"
              title="The tracker is not connected"
            />
          ) : status === "loading" ? (
            <LoadingSkeleton
              rows={3}
              columns={columns}
              label="career actions"
            />
          ) : (
            <PartDown title="The tracker is unavailable">
              <LoadingSkeleton rows={3} columns={4} label="career actions" />
            </PartDown>
          )}
        </WorkspaceSection>
        <WorkspaceSection
          title="Today"
          actions={
            tracker && (
              <Button
                label="Past opportunities"
                size="sm"
                variant="ghost"
                href={`${tracker}#gid=26031204`}
                target="_blank"
                rel="noopener noreferrer"
              />
            )
          }
        >
          <VStack className="workspace-detail">
            <DefinitionList
              label="Today"
              items={[
                [
                  "Applications",
                  covered ? (
                    <Withheld key="count" size="title" />
                  ) : (
                    snapshot &&
                    (snapshot.day === dayKey(Date.now())
                      ? `${snapshot.submitted} of ${DAILY_TARGET} submitted`
                      : "Not counted yet today")
                  ),
                ],
              ]}
            />
          </VStack>
        </WorkspaceSection>
      </VStack>
    </WorkspacePage>
  );
}
