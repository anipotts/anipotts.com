import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { CaretRightIcon } from "@phosphor-icons/react";
import type { DataResult } from "../../data/personal-context";
import { DataReadSession, type DataReader } from "../../lib/data-read-session";
import { fold } from "../../lib/fold";
import { opsServices } from "../../lib/ops-v1";
import { useOpsData, type OpsViewProps } from "../observability/frame";
import {
  dataSource,
  dataSourcesHref,
  type SourcesRoute,
} from "../../lib/data-routes";
import { deviceName } from "../../lib/naming";
import { BrandTile } from "../BrandTile";
import {
  CELL_WIDTHS,
  DataTable,
  Figure,
  InlineNotice,
  LOADING_PAGE_ROWS,
  LoadingSkeleton,
  RelativeTime,
  RowTitle,
  StateNotice,
  type Column,
} from "../workspace/Workspace";
import type { DataSourceRow } from "./data-model";
import { ReadNotice, type DataNavigate } from "./DataNotices";
import { SplitView, usePanelBeside } from "../astryx/SplitView";
import { CONNECTOR_GLYPHS, SourceStateMark } from "./source-marks";
import { SourcePanel } from "./SourcePanel";
import { useRoutedPanel } from "./useRoutedPanel";
import { readSourceCatalog } from "./source-catalog";
import {
  SOURCE_GROUPS,
  intervalText,
  sourceGroup,
  sourceRows,
  spanText,
  type SourceJobs,
  type SourceRow,
} from "./sources-model";
import "./sources.css";

type Failure = Exclude<DataResult, { state: "ready" }>;
type TableRow = SourceRow & Record<string, unknown>;

function Device({ id }: { id: string | null }) {
  if (!id) return null;
  return <BrandTile id={id} kind="device" size={20} label={deviceName(id)} />;
}

/** Whether a row shows System's counts. A discovered source has none to
 * show. An excluded one shows what System reports: no retrievable records
 * (0 since system#231) beside the revisions it retains, and a count that
 * ever disagrees stays visible for System to fix. */
const showsCounts = (row: SourceRow) => row.group !== "discovered";

/** What System found for a discovered source, when it says. */
const foundText = (row: SourceRow) =>
  row.group === "discovered" && row.discovered
    ? `${row.discovered.toLocaleString("en-US")} found`
    : null;

/** A phone's line 2, after the sync: what a discovered source holds, how
 * often a scheduled one runs, or the months an import covers. */
const contextText = (row: SourceRow) =>
  foundText(row) ??
  (row.state === "imported" ? null : intervalText(row.source)) ??
  spanText(row);

/**
 * A family's lead cell: the kit's row (workspace.css) with a button that
 * folds its accounts in and out, their count beside the name and a caret
 * that turns. Line 2 names the accounts.
 */
function FamilyTitle({
  row,
  open,
  onToggle,
}: {
  row: SourceRow;
  open: boolean;
  onToggle: (trigger: HTMLElement) => void;
}) {
  const accounts = row.accounts.map((account) => account.name).join(", ");
  const found = foundText(row);
  const Glyph = CONNECTOR_GLYPHS[row.connector];
  return (
    <div className="workspace-row sources-family">
      <span className="workspace-row-mark" title={row.name}>
        {row.tile ? (
          <BrandTile id={row.tile.id} kind={row.tile.kind} />
        ) : (
          <Glyph weight="regular" aria-hidden="true" />
        )}
        <span className="sr-only">{row.name}</span>
      </span>
      <div className="workspace-row-body">
        <div className="workspace-row-line">
          <button
            type="button"
            className="workspace-row-link sources-family-toggle"
            aria-expanded={open}
            aria-label={`${row.name}, ${row.accounts.length} accounts`}
            title={row.tooltip}
            onClick={(event) => onToggle(event.currentTarget)}
          >
            <span className="workspace-row-title">{row.name}</span>
            <span className="workspace-count sources-family-count">
              {row.accounts.length}
            </span>
            <CaretRightIcon
              weight="regular"
              aria-hidden="true"
              className="sources-family-caret"
            />
          </button>
        </div>
        <div className="workspace-row-meta">
          {syncTime(row) && (
            <span className="workspace-row-detail">
              <SyncTime row={row} />
            </span>
          )}
          <Text
            type="supporting"
            color="secondary"
            className="workspace-row-secondary"
          >
            <span title={accounts}>
              {found ? `${accounts}, ${found}` : accounts}
            </span>
          </Text>
        </div>
      </div>
    </div>
  );
}

/** A source on its own, or an account under its family. Either opens its
 * panel. */
function SourceTitle({
  row,
  family,
  selected,
  controls,
  onSelect,
}: {
  row: SourceRow;
  family?: string;
  selected: boolean;
  controls?: string;
  onSelect: (id: string, trigger: HTMLElement) => void;
}) {
  const id = row.source && dataSource(row.source.id);
  const title = (
    <RowTitle
      mark={
        row.tile ? (
          <BrandTile id={row.tile.id} kind={row.tile.kind} />
        ) : undefined
      }
      icon={row.tile ? undefined : CONNECTOR_GLYPHS[row.connector]}
      kind={row.tooltip}
      title={row.name}
      tooltip={row.tooltip}
      href={id ? dataSourcesHref(id) : undefined}
      onSelect={id ? (trigger) => onSelect(id, trigger) : undefined}
      isPressed={selected}
      controls={controls}
      linkLabel={family ? `${family} ${row.name}` : row.name}
      mobile={syncTime(row) ? <SyncTime row={row} /> : undefined}
      secondary={contextText(row) ?? undefined}
    />
  );
  return row.kind === "account" ? (
    <div className="sources-account">{title}</div>
  ) : (
    title
  );
}

/** The ops jobs sources name, each with its state and freshness budget,
 * from the ops snapshot (the reader's own gate, or the development
 * fixture). Mounted only when some source names a job. */
function JobStates({
  ops,
  onJobs,
}: {
  ops: OpsViewProps;
  onJobs: (jobs: SourceJobs | null) => void;
}) {
  // A stopped sampler's states are only last known, so nothing is judged.
  const { snapshot, stopped } = useOpsData(ops, false);
  useEffect(() => {
    onJobs(
      snapshot && !stopped
        ? new Map(
            opsServices(snapshot).map((service) => [
              service.id,
              { state: service.status.state },
            ]),
          )
        : null,
    );
  }, [snapshot, stopped, onJobs]);
  return null;
}

/** When a source last synced. An import has no sync, so it shows when its
 * newest record came in; one never connected or withdrawn shows nothing. */
const syncTime = (row: SourceRow) =>
  row.group === "excluded" || row.group === "discovered"
    ? null
    : (row.lastSync ?? row.lastSeen);

function SyncTime({ row }: { row: SourceRow }) {
  const at = syncTime(row);
  if (!at) return null;
  return row.lastSync ? (
    <RelativeTime value={at} label="Last sync" />
  ) : (
    <span className="sources-seen">
      <RelativeTime value={at} label="Newest record added" />
    </span>
  );
}

/** Every family and source, with each open family's accounts under it. */
function tableRows(rows: SourceRow[], open: ReadonlySet<string>): TableRow[] {
  return rows.flatMap((row) =>
    row.kind === "family" && open.has(row.key) ? [row, ...row.accounts] : [row],
  ) as TableRow[];
}

/** "Jan 2019 to Sep 2026" on one line. */
const COVERS_WIDTH = 196;

/** Coming back to the tab after this long reads the sources again. */
const REFRESH_AFTER = 60_000;

/** The table's columns. `beside` an open source keeps the short ones. */
function sourceColumns(
  beside: boolean,
  title: Column<TableRow>["render"],
): Column<TableRow>[] {
  // These headers and widths are schema, not observations from the first page.
  // Missing device or sync values leave empty cells in the same columns.
  return [
    {
      key: "source",
      priority: 0,
      header: "Source",
      render: title,
    },
    ...(beside
      ? []
      : ([
          {
            key: "covers",
            priority: 3,
            header: "Covers",
            width: COVERS_WIDTH,
            hideBelow: "large",
            render: (row) => (
              <span className="sources-covers">
                {foundText(row) ?? spanText(row)}
              </span>
            ),
          },
          {
            key: "device",
            priority: 2,
            header: <span className="sr-only">Device</span>,
            width: CELL_WIDTHS.tile,
            hideBelow: "large",
            render: (row) => <Device id={row.device} />,
          },
        ] satisfies Column<TableRow>[])),
    {
      key: "state",
      priority: 0,
      header: "State",
      width: CELL_WIDTHS.state,
      render: (row) => <SourceStateMark state={row.state} />,
    },
    ...(beside
      ? []
      : ([
          {
            key: "records",
            priority: 1,
            header: "Records",
            width: CELL_WIDTHS.figure,
            numeric: true,
            render: (row) => (
              <Figure
                compact
                value={showsCounts(row) ? row.records : null}
                empty={showsCounts(row) ? "Unknown" : undefined}
              />
            ),
          },
        ] satisfies Column<TableRow>[])),
    {
      key: "sync",
      priority: 1,
      header: "Last sync",
      width: CELL_WIDTHS.time,
      render: (row) => <SyncTime row={row} />,
    },
  ];
}

/** The list before it is read. */
export function SourcesLoading() {
  return (
    <LoadingSkeleton
      label="sources"
      rows={LOADING_PAGE_ROWS}
      lines="phone"
      grouped
      columns={sourceColumns(false, () => null)}
    />
  );
}

/**
 * Sources by connector, the ones needing a look first. A source or an
 * account opens its panel; a family folds its accounts in and out. Sources
 * found but never connected sit last, folded.
 */
export function SourcesExplorer({
  reader,
  route,
  navigate,
  onCount,
  ops,
}: {
  reader: DataReader;
  route: SourcesRoute;
  navigate: DataNavigate;
  onCount?: (count: number | undefined) => void;
  /** The ops reader's gate and fixtures, for the jobs sources name. */
  ops?: OpsViewProps;
}) {
  const [sources, setSources] = useState<DataSourceRow[] | null>(null);
  const [total, setTotal] = useState<number | undefined>(undefined);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const session = useRef(new DataReadSession());
  // Sources are judged as of the read that brought them, so a page left open
  // never calls a source late on old news.
  const readAt = useRef(0);
  async function read({ quiet = false } = {}) {
    if (!quiet) setBusy(true);
    const catalog = await readSourceCatalog(reader, session.current);
    if (!catalog) return;
    // A refresh that fails keeps what is on screen.
    if (quiet && (catalog.failure || catalog.incomplete)) return;
    readAt.current = Date.now();
    setBusy(false);
    setTotal(catalog.total);
    setFailure(catalog.failure);
    setIncomplete(catalog.incomplete);
    setSources(catalog.sources);
  }
  useEffect(() => {
    void read();
    const current = session.current;
    const refresh = () => {
      if (!document.hidden && Date.now() - readAt.current > REFRESH_AFTER)
        void read({ quiet: true });
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      current.invalidate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader]);
  useEffect(
    () => onCount?.(failure ? undefined : total),
    [total, failure, onCount],
  );
  // A live source is judged through the ops job that collects it; the
  // snapshot is read only when some source names a job.
  const [jobs, setJobs] = useState<SourceJobs | null>(null);
  const wantsJobs =
    Boolean(ops?.enabled || ops?.fixture !== undefined) &&
    Boolean(sources?.some((source) => source.job));
  const rows = useMemo(
    () => (sources ? sourceRows(sources, jobs, readAt.current) : []),
    [sources, jobs],
  );
  const listRef = useRef<HTMLDivElement>(null);
  const detailId = useId();
  const beside = usePanelBeside() && route.id !== null;
  const { panel, select, close } = useRoutedPanel({
    id: route.id,
    itemHref: dataSourcesHref,
    listHref: dataSourcesHref(),
    navigate,
    list: listRef,
  });
  const familyOf = useMemo(
    () =>
      new Map(
        rows.flatMap((row) =>
          row.accounts.map((account) => [account.key, row] as const),
        ),
      ),
    [rows],
  );
  const opened = useMemo(
    () =>
      rows
        .flatMap((row) => (row.kind === "family" ? row.accounts : [row]))
        .find((row) => row.source?.id === route.id) ?? null,
    [rows, route.id],
  );
  // A link to one account shows it in its family.
  const openFamily = opened && familyOf.get(opened.key)?.key;
  useEffect(() => {
    if (openFamily)
      setOpen((current) =>
        current.has(openFamily) ? current : new Set(current).add(openFamily),
      );
  }, [openFamily]);
  // The folded group counts the sources it holds, not the rows it draws.
  const discovered = useMemo(
    () =>
      sources?.filter(
        (source) => sourceGroup(source, null, readAt.current) === "discovered",
      ).length ?? 0,
    [sources],
  );
  if (failure && sources && !sources.length)
    return busy ? (
      <StateNotice kind="empty" title="Retrying sources…" />
    ) : (
      <ReadNotice result={failure} onRetry={() => void read()}>
        <SourcesLoading />
      </ReadNotice>
    );
  if (sources && !rows.length)
    return <StateNotice kind="empty" title="No sources yet" />;
  const toggle = ({ key, accounts }: SourceRow, trigger: HTMLElement) => {
    const table = trigger.closest<HTMLElement>(".workspace-table-frame");
    // The control, not the state, knows about a close still under way.
    const closing = trigger.getAttribute("aria-expanded") === "true";
    const under = new Set(accounts.map((account) => account.key));
    fold(
      table,
      () =>
        setOpen((current) => {
          const next = new Set(current);
          if (closing) next.delete(key);
          else next.add(key);
          return next;
        }),
      {
        trigger,
        leaving: closing
          ? [...(table?.querySelectorAll<HTMLElement>("tr") ?? [])].filter(
              ({ dataset }) => under.has(dataset.recordId ?? ""),
            )
          : [],
      },
    );
  };
  const columns = sourceColumns(beside, (row) =>
    row.kind === "family" ? (
      <FamilyTitle
        row={row}
        open={open.has(row.key)}
        onToggle={(trigger) => toggle(row, trigger)}
      />
    ) : (
      <SourceTitle
        row={row}
        family={familyOf.get(row.key)?.name}
        selected={route.id !== null && row.source?.id === route.id}
        controls={route.id ? detailId : undefined}
        onSelect={select}
      />
    ),
  );
  return (
    <SplitView
      list={
        !sources ? (
          <LoadingSkeleton
            label="sources"
            rows={LOADING_PAGE_ROWS}
            lines="phone"
            grouped
            columns={columns}
          />
        ) : (
          <VStack
            gap={3}
            aria-busy={busy}
            className="sources-view"
            ref={listRef}
          >
            {wantsJobs && ops && <JobStates ops={ops} onJobs={setJobs} />}
            <DataTable
              tableId="data-sources"
              phoneDetails
              groupCounts={Object.fromEntries(
                Object.keys(SOURCE_GROUPS).map((group) => [
                  group,
                  rows
                    .filter((row) => row.group === group)
                    .reduce(
                      (count, row) =>
                        count +
                        (row.kind === "family" ? row.accounts.length : 1),
                      0,
                    ),
                ]),
              )}
              rows={tableRows(rows, open)}
              rowKey="key"
              label="Sources"
              noun={["source", "sources"]}
              columns={columns}
              groupBy={(row) => row.group}
              groupLabel={(key) =>
                SOURCE_GROUPS[key as keyof typeof SOURCE_GROUPS]
              }
              foldGroup="discovered"
              foldCount={discovered}
            />
            {incomplete && (
              <InlineNotice tone="warning" title="More sources unreadable" />
            )}
          </VStack>
        )
      }
      panel={
        route.id && (
          <SourcePanel
            id={detailId}
            panelRef={panel}
            row={opened}
            loading={!sources}
            family={opened ? familyOf.get(opened.key)?.name : undefined}
            onClose={close}
          />
        )
      }
    />
  );
}
