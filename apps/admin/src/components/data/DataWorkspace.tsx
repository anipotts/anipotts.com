import React, { useCallback, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import {
  DATA_VIEW_TITLES,
  type RecordsRoute,
  type SourcesRoute,
} from "../../lib/data-routes";
import type { DataFixture } from "../../lib/data-fixture-reader";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import type { OpsViewProps } from "../observability/frame";
import { usePanelBeside } from "../astryx/SplitView";
import {
  HiddenBadge,
  SampleBadge,
  WorkspacePage,
} from "../workspace/Workspace";
import { useDataSession } from "./useDataSession";
import {
  DataSessionControl,
  SessionNotice,
  type DataNavigate,
} from "./DataNotices";
import {
  RECORDS,
  RecordsExplorer,
  RecordsLoading,
  RecordsToolbar,
} from "./RecordsView";
import { SourcesExplorer, SourcesLoading } from "./SourcesView";
import "./data-workspace.css";

export type { DataNavigate } from "./DataNotices";

/**
 * Records and Sources, which read the private reader through one session
 * that opens on its own, is shared by every Data view in this document, and
 * is memory only. Health and Knowledge are their own views (PanelView,
 * KnowledgeView), siblings in the same shell.
 */
export function DataWorkspace({
  route,
  navigate,
  enabled,
  fixture,
  session: injected,
  fetch: fetcher,
  ops,
}: {
  route: RecordsRoute | SourcesRoute;
  navigate: DataNavigate;
  enabled: boolean;
  fixture?: DataFixture;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
  /** The ops reader's gate and fixtures: Sources joins each source's job. */
  ops?: OpsViewProps;
}) {
  const session = useDataSession({
    enabled,
    fixture,
    session: injected,
    fetch: fetcher,
  });
  const [count, setCount] = useState<number | undefined>(undefined);
  const [noun, setNoun] = useState(RECORDS);
  const countRecords = useCallback((next: number | undefined, of = RECORDS) => {
    setCount(next);
    setNoun(of);
  }, []);
  const split = usePanelBeside();
  const ready = session.status === "ready" && session.reader;
  const recordOpen = route.id !== null;
  const label = DATA_VIEW_TITLES[route.view].toLowerCase();
  let body: React.ReactNode;
  if (!ready) {
    body =
      route.view === "records" ? (
        <VStack gap={4} className="data-records-list">
          {session.status === "opening" && (
            <RecordsToolbar
              disabled
              route={route}
              navigate={navigate}
              onGrouping={() => {}}
            />
          )}
          <SessionNotice session={session} label={label}>
            <RecordsLoading />
          </SessionNotice>
        </VStack>
      ) : (
        <SessionNotice session={session} label={label}>
          <SourcesLoading />
        </SessionNotice>
      );
  } else if (route.view === "records") {
    body = (
      <RecordsExplorer
        key={session.generation}
        reader={session.reader!}
        route={route}
        navigate={navigate}
        split={split}
        onCount={countRecords}
      />
    );
  } else {
    body = (
      <SourcesExplorer
        key={session.generation}
        reader={session.reader!}
        route={route}
        navigate={navigate}
        onCount={setCount}
        ops={ops}
      />
    );
  }
  return (
    <div
      className="data-workspace"
      data-view={route.view}
      data-record-open={ready && recordOpen ? "true" : "false"}
    >
      <WorkspacePage
        title={DATA_VIEW_TITLES[route.view]}
        count={ready ? count : undefined}
        countNoun={route.view === "sources" ? ["source", "sources"] : noun}
        badge={
          <>
            {session.fixture && (
              // Records are always the samples; Sources can be a replay of
              // System's catalog, judged by a replayed snapshot's jobs.
              <SampleBadge
                from={route.view === "sources" ? ["sources", "snapshot"] : []}
              />
            )}
            {route.view === "records" && <HiddenBadge />}
          </>
        }
        actions={
          session.status !== "off" ? (
            <DataSessionControl session={session} />
          ) : undefined
        }
      >
        {body}
      </WorkspacePage>
    </div>
  );
}
