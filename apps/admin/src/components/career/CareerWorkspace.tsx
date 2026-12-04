import { useEffect, useMemo, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { Button } from "@astryxdesign/core/Button";
import { WorkspacePage, WorkspaceSection } from "../workspace/Workspace";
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
};

const timeout = 10_000;
const date = /^\d{4}-\d{2}-\d{2}$/;
const dateInNewYork = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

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

  useEffect(() => {
    if (!enabled) return;
    trackPrivateSession(session);
    const stop = session.subscribe(() => {
      const state = session.getState();
      if (state.status !== "cleared") return;
      setSnapshot(null);
      if (state.reason === "denied" || state.reason === "unavailable")
        setStatus("unavailable");
    });
    return () => {
      stop();
      releasePrivateSession(session);
    };
  }, [enabled, session]);

  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled, session, refresh]);

  const first = snapshot?.attention[0];
  const practice =
    first?.practice === "Timed reasoning"
      ? "Do a short timed reasoning set, then explain the questions you missed."
      : first?.practice === "Math screen"
        ? "Practice mental arithmetic, then teach one worked example aloud."
        : "Try one Python 3 problem on your own. Take one hint if you get stuck, then explain your approach or a mistake aloud.";
  const stale =
    snapshot &&
    (status !== "ready" ||
      Date.now() - Date.parse(snapshot.updatedAt) > 15 * 60_000);
  const tracker =
    snapshot &&
    `https://docs.google.com/spreadsheets/d/${snapshot.tracker}/edit`;

  return (
    <WorkspacePage
      title="Career"
      actions={
        enabled && (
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
        )
      }
    >
      <VStack gap={8}>
        {!snapshot && (
          <p role="status">
            {!enabled
              ? "Tracker connection is off."
              : status === "loading"
                ? "Loading the tracker…"
                : "The tracker is unavailable."}
          </p>
        )}
        {snapshot && (
          <>
            <p role="status">
              {stale ? "Tracker may be out of date. " : ""}Last updated{" "}
              {new Date(snapshot.updatedAt).toLocaleString("en-US", {
                timeZone: "America/New_York",
                timeZoneName: "short",
              })}
              .
            </p>
            <WorkspaceSection title="Due">
              {snapshot.attention.length === 0 ? (
                <p>No actions queued.</p>
              ) : (
                <VStack as="ul" gap={3}>
                  {snapshot.attention.map((item) => (
                    <li key={JSON.stringify(item)}>
                      <p>
                        <strong>{item.company}</strong>
                        {item.role && ` / ${item.role}`}
                      </p>
                      <p>
                        {item.action} ({item.due ?? "no date given"})
                      </p>
                    </li>
                  ))}
                </VStack>
              )}
              {tracker && (
                <a
                  style={{ textDecoration: "underline" }}
                  href={`${tracker}#gid=26031203`}
                >
                  Open tracker
                </a>
              )}
            </WorkspaceSection>
          </>
        )}
        <WorkspaceSection title="Practice suggestion">
          <p>{practice}</p>
        </WorkspaceSection>
        {tracker && (
          <>
            <WorkspaceSection title="Progress">
              {snapshot?.day === dateInNewYork.format(new Date()) ? (
                <p>{snapshot?.submitted} of 15 verified submissions today</p>
              ) : (
                <p>Today’s submission count is unavailable.</p>
              )}
              <a
                style={{ textDecoration: "underline" }}
                href={`${tracker}#gid=26031204`}
              >
                Search past opportunities
              </a>
            </WorkspaceSection>
          </>
        )}
        <a href="/">Back to overview</a>
      </VStack>
    </WorkspacePage>
  );
}
