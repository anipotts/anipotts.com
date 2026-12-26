import React, { useMemo, useState } from "react";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { deviceName } from "../../lib/naming";
import { VStack } from "@astryxdesign/core/VStack";
import {
  BellSimpleIcon,
  DesktopIcon,
  FunnelSimpleIcon,
  SortAscendingIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  OPS_PROBLEM_STATES,
  deriveOpsAlerts,
  opsTransitionsFrom,
  worse,
  type OpsAlert,
  type OpsEventLog,
} from "../../lib/ops-events";
import { opsDetailText, opsDistinctNames } from "../../lib/ops-view";
import {
  opsServices,
  type OpsServiceView,
  type OpsSnapshot,
} from "../../lib/ops-v1";
import {
  OPS_STRIP_DAYS,
  opsPaused,
  type OpsHistory,
} from "../../lib/ops-insights";
import { SplitView } from "../astryx/SplitView";
import {
  CELL_WIDTHS,
  DataTable,
  DetailText,
  Figure,
  FilterBar,
  FilterMenu,
  RelativeTime,
  RowTitle,
  StateBadge,
  StateCell,
  StateNotice,
  WorkspaceSection,
  YieldOnly,
  badgeFor,
  figureWidth,
  leadWidth,
  stateWidth,
  titleWidth,
  type Column,
} from "../workspace/Workspace";
import {
  DeviceTile,
  AlertFor,
  AlertStart,
  alertStartText,
  EntryTile,
  OPS_WIDTHS,
  PastState,
  entryKeep,
  entryKind,
  entryNaming,
} from "./cells";
import { EntryPanel, OPS_PANEL_ID } from "./EntryPanel";
import {
  OpsPage,
  catalogOf,
  opsEventsGap,
  useOpsHistories,
  type OpsData,
} from "./frame";
import { HealthStrip } from "./HealthStrip";
import {
  opsSelectionHref,
  opsSelectionParam,
  useOpsSelection,
} from "./selection";

const ALERTS_PATH = "/observability/alerts";

const SORTS: Readonly<Record<string, string>> = {
  severity: "Severity",
  oldest: "Oldest first",
  name: "Name",
};

export type AlertRow = OpsAlert & {
  name: string;
  /** The end of `name` a title keeps whole: its host, when two entries
   * share the name. */
  keep?: string;
  kind: string | null;
  host: string | null;
  runbook: string | null;
} & Record<string, unknown>;

/**
 * Alerts the snapshot shows that no transition opened (A-31): an entry in a
 * problem state whose episode began before the events held, or whose change
 * is not read yet. System keeps events 35 days, so a problem older than
 * that would otherwise leave Alerts reading "Nothing firing" while Status
 * shows it failing. Its start was never observed, so none is made up: it
 * started before the oldest event held when the entry has no transition in
 * the log, and is unknown otherwise.
 */
function unopenedAlerts(
  alerts: readonly OpsAlert[],
  events: OpsEventLog | null,
  snapshot: OpsSnapshot | null,
): OpsAlert[] {
  if (!snapshot) return [];
  const firing = new Set(
    alerts.filter((alert) => alert.status === "firing").map((a) => a.subject),
  );
  const changed = new Set(
    (events?.transitions ?? []).map((event) => event.subject),
  );
  const from = events ? opsTransitionsFrom(events) : null;
  return opsServices(snapshot)
    .filter(
      (service) =>
        !service.missingStatus &&
        !opsPaused(service) &&
        OPS_PROBLEM_STATES.includes(service.status.state) &&
        !firing.has(service.id),
    )
    .map((service) => ({
      subject: service.id,
      status: "firing",
      state: service.status.state,
      peak: service.status.state,
      since: null,
      startedBefore: changed.has(service.id) ? null : from,
      resolvedAt: null,
      detail: opsDetailText(service),
      incidents:
        (alerts.find((alert) => alert.subject === service.id)?.incidents ?? 0) +
        1,
    }));
}

/**
 * A firing alert as the snapshot reads now (A-31). System writes a
 * transition only when a state changes, so the opening transition's detail
 * freezes ("disk 85% used") while the entry's own reading moves on ("disk
 * 89% used"). While the snapshot shows the entry in a problem state, the
 * alert takes that state and detail; the transitions keep their own in the
 * entry's Changes. A resolved alert keeps what its episode said.
 */
function current(
  alert: OpsAlert,
  services: ReadonlyMap<string, OpsServiceView>,
  newer: boolean,
): OpsAlert | null {
  if (alert.status !== "firing") return alert;
  const service = services.get(alert.subject);
  if (!service || service.missingStatus) return alert;
  const state = service.status.state;
  if (OPS_PROBLEM_STATES.includes(state))
    return {
      ...alert,
      state,
      peak: worse(alert.peak, state),
      detail: opsDetailText(service),
    };
  // The snapshot read after the alert's last change says otherwise: it is
  // not firing as Status shows it. Ok has recovered, its change not read
  // yet (it lists again once the ok transition arrives, as resolved);
  // unknown is unknown, never a problem still claimed.
  if (!newer) return alert;
  if (state === "ok") return null;
  return { ...alert, state, detail: opsDetailText(service) };
}

/** Alerts with the catalog's name, kind and runbook, firing first: those
 * from transitions, newest first, then those only the snapshot shows. */
export function opsAlertRows(
  events: OpsEventLog | null,
  snapshot: OpsSnapshot | null,
): AlertRow[] {
  const catalog = catalogOf(snapshot);
  const names = opsDistinctNames(snapshot?.catalog ?? []);
  const services = new Map(
    (snapshot ? opsServices(snapshot) : []).map((service) => [
      service.id,
      service,
    ]),
  );
  // When each entry last changed, so the snapshot overrides a firing alert
  // only once it was read after that change.
  const changedAt = new Map<string, string>();
  for (const event of events?.transitions ?? []) {
    const at = changedAt.get(event.subject);
    if (!at || event.at > at) changedAt.set(event.subject, event.at);
  }
  const generated = snapshot?.generated_at ?? "";
  const derived = deriveOpsAlerts(events?.transitions ?? []).flatMap(
    (alert) => {
      // An entry System no longer watches never fires on forever under its
      // raw id: no later ok can ever arrive for it.
      if (alert.status === "firing" && snapshot && !catalog.has(alert.subject))
        return [];
      // Off on purpose is not a fault: Status lists it as paused.
      const service = services.get(alert.subject);
      if (alert.status === "firing" && service && opsPaused(service)) return [];
      const read = current(
        alert,
        services,
        generated > (changedAt.get(alert.subject) ?? ""),
      );
      return read ? [read] : [];
    },
  );
  const unopened = unopenedAlerts(derived, events, snapshot);
  // One row per entry: a problem the snapshot shows replaces the entry's
  // last resolved episode.
  const reopened = new Set(unopened.map((alert) => alert.subject));
  const alerts = [
    ...derived.filter((alert) => alert.status === "firing"),
    ...unopened,
    ...derived.filter(
      (alert) => alert.status === "resolved" && !reopened.has(alert.subject),
    ),
  ];
  return alerts.map((alert) => {
    const entry = catalog.get(alert.subject);
    return {
      ...alert,
      name: entry ? entryNaming(entry, names).name : alert.subject,
      keep: entry ? entryKeep(entry, names) : undefined,
      kind: entry?.kind ?? null,
      host: entry?.host ?? null,
      runbook: entry?.runbook ?? null,
    };
  });
}

/** An alert opens in admin first; its runbook is an action there. */
export function opsAlertHref(subject: string) {
  return opsSelectionHref(ALERTS_PATH, "alert", subject);
}

/** The alert a URL opens, when it names a well-formed catalog id. */
export function opsAlertParam(search: string): string | null {
  return opsSelectionParam(search, "alert");
}

/** An alert's state: a firing one's live chip (a quiet dot never shows,
 * since an alert is never ok); a resolved one's past state in muted words,
 * "was failing", so a past problem never reads as current. */
function AlertState({ row }: { row: AlertRow }) {
  return row.status === "firing" ? (
    <StateCell domain="ops" state={row.state} />
  ) : (
    <PastState state={row.peak} was />
  );
}

/**
 * Firing or resolved alerts as incidents, in the compact row every admin
 * table uses. The whole row opens the alert in admin (on the Alerts page, in
 * place); the runbook is the row's one action. Firing and Resolved share one
 * set of columns, so the two tables line up: the state (live for a firing
 * alert, "was failing" for a resolved one), when it started and resolved,
 * how long it lasted (live while it fires) and what System says. Every
 * column but the name and the detail is sized to what it holds; the name
 * keeps room for the longest one in either table (`names`), and the detail
 * takes the rest, giving way first. Below large the detail is line 2.
 */
/** The Started column's width on the Alerts page: an age ("23h ago") by
 * default, or the widest "Before Sep 22, 17:26" a row with an unobserved
 * start reads, so that bound is never cut (A-31). Firing and Resolved share
 * it, so their columns line up. */
export function alertStartWidth(
  rows: readonly OpsAlert[],
  now: number = Date.now(),
): number {
  let widest = 0;
  for (const row of rows) {
    const text = alertStartText(row, now);
    // A time draws its digits in tabular numerals, wider than a
    // proportional "1", so "Before Sep 11, 11:11" is measured at them.
    if (text) widest = Math.max(widest, figureWidth(text));
  }
  return widest
    ? Math.max(OPS_WIDTHS.age, Math.ceil(START_CHROME + widest))
    : OPS_WIDTHS.age;
}

/** A time cell's inset. */
const START_CHROME = 24;

/** The State column's width on the Alerts page: its widest cell, a firing
 * alert's chip or a resolved one's "was degraded", so a table of short
 * chips gives the name the rest. Firing and Resolved share it. */
export function alertStateWidth(rows: readonly OpsAlert[]): number {
  return stateWidth(
    "ops",
    rows.filter((row) => row.status === "firing").map((row) => row.state),
    rows
      .filter((row) => row.status !== "firing")
      .map((row) =>
        titleWidth(`was ${badgeFor("ops", row.peak).label.toLowerCase()}`),
      ),
  );
}

/** The widest "Seen ..." a bounded start reads in a short column, "Seen
 * just now" or "Seen 999d ago", with a last column's 28px of insets. */
const SEEN_WIDTH = Math.ceil(
  28 + Math.max(figureWidth("Seen just now"), figureWidth("Seen 999d ago")),
);

export function AlertsTable({
  rows,
  loading = false,
  loadingRows,
  resolved = false,
  incidents = false,
  now,
  serverNow,
  selected,
  onSelect,
  names,
  startWidth,
  stateColumnWidth,
  histories = null,
}: {
  rows: AlertRow[];
  /** Each entry's daily strip, for the incident columns. */
  histories?: ReadonlyMap<string, OpsHistory> | null;
  loading?: boolean;
  loadingRows?: number;
  /** The State column's width (alertStateWidth), shared by the page's
   * tables; this table's own rows' otherwise. */
  stateColumnWidth?: number;
  /** The Started column's width (alertStartWidth), shared by the page's
   * tables; this table's own rows' otherwise. */
  startWidth?: number;
  /** Every name the page shows, so Firing and Resolved keep one name
   * column width and line up; the rows' own names otherwise. */
  names?: readonly string[];
  resolved?: boolean;
  /** The Alerts page's incident columns; without it the summary the
   * overview shows (alert, state, since). */
  incidents?: boolean;
  now?: number;
  /** The server render's clock, so a live duration hydrates in step. */
  serverNow?: number;
  selected?: string | null;
  onSelect?: (subject: string, trigger: HTMLElement) => void;
}) {
  const clock = serverNow ?? now ?? Date.now();
  // Beside an open panel the list keeps the alert, its state and its time.
  // Below 960px an open panel is the page and the list steps aside
  // (styles/shell.css), so an open panel always means the short list, and
  // the server writes the layout the browser keeps.
  const narrow = Boolean(selected);
  const full = incidents && !narrow;
  const leadRoom = leadWidth(names ?? rows.map((row) => row.name));
  // The incident tables size their state and times to what they hold; the
  // overview's summary keeps the kit's widths, so its columns line up with
  // every other overview section.
  const widths = incidents
    ? {
        state: stateColumnWidth ?? alertStateWidth(rows),
        time: OPS_WIDTHS.age,
        start: startWidth ?? alertStartWidth(rows, clock),
      }
    : {
        state: CELL_WIDTHS.state,
        time: CELL_WIDTHS.time,
        start: CELL_WIDTHS.time,
      };
  const lead: Column<AlertRow> = {
    key: "alert",
    priority: 0,
    header: "Alert",
    // The incident columns give way to the name: State moves to line 2,
    // then Started goes (For still says how long).
    room: full ? leadRoom : undefined,
    render: (row) => {
      // The row's name is already the one to show (with its host when two
      // entries share it); only the tiles come from naming.
      const naming = {
        ...entryNaming({
          id: row.subject,
          name: row.name,
          kind: row.kind,
          host: row.host,
        }),
        name: row.name,
      };
      return (
        <RowTitle
          mark={<EntryTile naming={naming} />}
          kind={entryKind(
            { id: row.subject, name: row.name, kind: row.kind },
            naming,
          )}
          title={row.name}
          // A name two Macs share carries its host in words at every width:
          // the device tile beside it is too small to tell them apart.
          keep={row.keep}
          href={opsAlertHref(row.subject)}
          onSelect={
            onSelect ? (trigger) => onSelect(row.subject, trigger) : undefined
          }
          isPressed={onSelect ? selected === row.subject : undefined}
          controls={
            onSelect && selected === row.subject ? OPS_PANEL_ID : undefined
          }
          tooltip={row.detail ? `${row.subject}\n${row.detail}` : row.subject}
          mobile={
            <>
              {naming.device && <span>{deviceName(row.host)}</span>}
              <YieldOnly column="state">
                {row.status === "firing" ? (
                  <StateBadge domain="ops" state={row.state} />
                ) : (
                  <PastState state={row.peak} was />
                )}
              </YieldOnly>
              <span>
                <AlertStart alert={row} now={now} seen />
              </span>
              {row.detail && (
                <span className="ops-reason">
                  <DetailText lines={2}>{row.detail}</DetailText>
                </span>
              )}
            </>
          }
          mobileBelow={full ? "large" : "compact"}
          // As Status does: the time, then the device in a slot of its own
          // (empty for a host, whose tile is the device), so the tiles form
          // one column down a phone's rows.
          end={
            <>
              {incidents && !resolved ? (
                // How long it has fired; with no observed start, when it
                // was seen.
                row.since ? (
                  <AlertFor alert={row} now={now} serverNow={clock} />
                ) : (
                  <AlertStart alert={row} now={now} seen />
                )
              ) : resolved ? (
                <RelativeTime value={row.resolvedAt} now={now} />
              ) : (
                <AlertStart alert={row} now={now} seen />
              )}
              <span className="ops-device-slot">
                {naming.device && <DeviceTile device={row.host} />}
              </span>
            </>
          }
        />
      );
    },
  };
  const state: Column<AlertRow> = {
    key: "state",
    compact: "inline",
    compactLabel: false,
    priority: 1,
    header: "State",
    width: widths.state,
    yieldOrder: full ? 1 : undefined,
    render: (row) => <AlertState row={row} />,
  };
  // The short columns (the overview's, and the list beside a panel) say a
  // bound as "Seen 7h ago", which an age's width cannot hold: the widest it
  // can read, at tabular digits, with the last column's 12px and 16px insets.
  // Reserve it even before rows arrive, so snapshot-only alerts do not shift loading columns.
  const since: Column<AlertRow> = {
    key: "since",
    compact: !full && !resolved ? "trailing" : "inline",
    compactLabel: full || resolved,
    priority: 1,
    header: full ? "Started" : "Since",
    width: full ? widths.start : Math.max(widths.time, SEEN_WIDTH),
    yieldOrder: full ? 2 : undefined,
    render: (row) => <AlertStart alert={row} now={now} seen={!full} />,
  };
  const resolvedAt: Column<AlertRow> = {
    key: "resolved",
    priority: 1,
    header: "Resolved",
    width: widths.time,
    render: (row) =>
      row.resolvedAt ? (
        <RelativeTime value={row.resolvedAt} now={now} />
      ) : (
        <span className="sr-only">Still firing</span>
      ),
  };
  if (narrow) return table([lead, state, resolved ? resolvedAt : since]);
  if (!incidents) return table([lead, state, since]);
  return table([
    lead,
    {
      key: "device",
      priority: 1,
      header: <span className="sr-only">Device</span>,
      width: OPS_WIDTHS.tile,
      // Below large the tile leads line 2, so names keep the width.
      hideBelow: "large",
      render: (row) =>
        entryNaming({
          id: row.subject,
          name: row.name,
          kind: row.kind,
          host: row.host,
        }).device ? (
          <DeviceTile device={row.host} />
        ) : null,
    },
    state,
    // One time each, so the two tables hold the same columns and line up. A
    // resolved alert's start is in its panel.
    resolved ? { ...resolvedAt, width: widths.start, yieldOrder: 2 } : since,
    {
      key: "lasted",
      // A firing alert has not ended: it has fired "For" so long, and only
      // a resolved one "Lasted".
      header: "Duration",
      width: OPS_WIDTHS.figure + 16,
      numeric: true,
      render: (row) => <AlertFor alert={row} now={now} serverNow={clock} />,
    },
    {
      key: "incidents",
      priority: 1,
      // How often this entry broke in the events held: 1 is an accident, 34
      // is a check to fix.
      header: "Times",
      width: OPS_WIDTHS.figure,
      numeric: true,
      hideBelow: "large",
      render: (row) => (
        <Figure value={row.since || row.startedBefore ? row.incidents : null} />
      ),
    },
    {
      key: "days",
      priority: 3,
      header: `Last ${OPS_STRIP_DAYS} days`,
      width: OPS_WIDTHS.strip,
      hideBelow: "wide",
      render: (row) => (
        <HealthStrip history={histories?.get(row.subject) ?? null} />
      ),
    },
    {
      key: "detail",
      priority: 2,
      header: "Detail",
      share: 0.6,
      reserve: leadRoom,
      // Beside the rail at large the column drops (a container query) and
      // the detail is line 2, so it asks no least width of its own.
      min: 0,
      hideBelow: "large",
      render: (row) =>
        row.detail ? <DetailText lines={2}>{row.detail}</DetailText> : null,
    },
  ]);

  function table(columns: Column<AlertRow>[]) {
    // With the incident columns, a table too narrow to show its detail
    // whole moves it to line 2 (observability-workspace.css).
    return (
      <div className={full ? "ops-alerts" : undefined}>
        <DataTable
          tableId={resolved ? "ops-alerts-resolved" : "ops-alerts-firing"}
          rows={rows}
          loading={loading}
          loadingRows={loadingRows}
          columns={columns}
          rowKey="subject"
          label={resolved ? "Resolved alerts" : "Firing alerts"}
          noun={["alert", "alerts"]}
          footer={false}
        />
      </div>
    );
  }
}

export function AlertsView({
  data,
  initial,
}: {
  data: OpsData;
  initial: string | null;
}) {
  const [query, setQuery] = useState("");
  const [host, setHost] = useState("");
  const [severity, setSeverity] = useState("");
  const [sort, setSort] = useState("severity");
  const history = opsEventsGap(data) ? null : data.events;
  const rows = useMemo(
    () => opsAlertRows(history, data.snapshot),
    [history, data.snapshot],
  );
  const histories = useOpsHistories(data);
  const { selected, open, close, panel } = useOpsSelection(initial, {
    path: ALERTS_PATH,
    param: "alert",
  });
  // The names the incident tables draw, a shared name's host included, so
  // the Alert column keeps room for the longest on one line.
  const names = useMemo(() => rows.map((row) => row.name), [rows]);
  const startWidth = alertStartWidth(rows, data.fixedNow ?? data.serverNow);
  const stateColumnWidth = alertStateWidth(rows);
  const hosts = [
    ...new Set(rows.flatMap((row) => (row.host ? [row.host] : []))),
  ].sort();
  const matching = rows.filter(
    (row) =>
      (!host || row.host === host) &&
      (!query.trim() ||
        [row.name, row.host, row.detail].some((value) =>
          value?.toLowerCase().includes(query.trim().toLowerCase()),
        )),
  );
  const ranks = ["failing", "degraded", "stale"];
  const rank = (state: string) => {
    const index = ranks.indexOf(state);
    return index === -1 ? ranks.length : index;
  };
  const firing = matching.filter(
    (row) => row.status === "firing" && (!severity || row.state === severity),
  );
  firing.sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    const state = sort === "severity" ? rank(a.state) - rank(b.state) : 0;
    const start =
      (a.since ? Date.parse(a.since) : Number.MAX_SAFE_INTEGER) -
      (b.since ? Date.parse(b.since) : Number.MAX_SAFE_INTEGER);
    return state || start || a.name.localeCompare(b.name);
  });
  const resolved = matching.filter(
    (row) => !severity && row.status === "resolved",
  );
  const filtered = Boolean(query || host || severity || sort !== "severity");
  const current = selected
    ? rows.find((row) => row.subject === selected)
    : undefined;
  const service = useMemo(
    () =>
      current && data.snapshot
        ? (opsServices(data.snapshot).find(
            (entry) => entry.id === current.subject,
          ) ?? null)
        : null,
    [current, data.snapshot],
  );
  const shownSelection = current ? selected : null;
  return (
    <OpsPage data={data} view="alerts" retained>
      {rows.length ? (
        <SplitView
          className="ops-split"
          list={
            <VStack gap={6}>
              <FilterBar
                search={{
                  label: "Search alerts",
                  value: query,
                  onChange: setQuery,
                }}
              >
                <FilterMenu
                  label="Host"
                  icon={DesktopIcon}
                  value={host ? deviceName(host) : "All"}
                  isActive={Boolean(host)}
                >
                  <DropdownMenuRadioGroup
                    label="Host"
                    value={host}
                    onChange={setHost}
                  >
                    <DropdownMenuRadioItem value="" label="All hosts" />
                    {hosts.map((item) => (
                      <DropdownMenuRadioItem
                        key={item}
                        value={item}
                        label={deviceName(item)}
                      />
                    ))}
                  </DropdownMenuRadioGroup>
                </FilterMenu>
                <FilterMenu
                  label="State"
                  icon={FunnelSimpleIcon}
                  value={severity ? badgeFor("ops", severity).label : "All"}
                  isActive={Boolean(severity)}
                >
                  <DropdownMenuRadioGroup
                    label="State"
                    value={severity}
                    onChange={setSeverity}
                  >
                    <DropdownMenuRadioItem value="" label="All states" />
                    {ranks.map((state) => (
                      <DropdownMenuRadioItem
                        key={state}
                        value={state}
                        label={badgeFor("ops", state).label}
                      />
                    ))}
                  </DropdownMenuRadioGroup>
                </FilterMenu>
                <FilterMenu
                  label="Sort"
                  icon={SortAscendingIcon}
                  value={SORTS[sort]!}
                  isActive={sort !== "severity"}
                >
                  <DropdownMenuRadioGroup
                    label="Sort"
                    value={sort}
                    onChange={setSort}
                  >
                    {Object.entries(SORTS).map(([value, label]) => (
                      <DropdownMenuRadioItem
                        key={value}
                        value={value}
                        label={label}
                      />
                    ))}
                  </DropdownMenuRadioGroup>
                </FilterMenu>
                {filtered && (
                  <IconButton
                    label="Reset filters"
                    tooltip="Reset filters"
                    variant="ghost"
                    size="sm"
                    icon={<XIcon weight="regular" aria-hidden="true" />}
                    onClick={() => {
                      setQuery("");
                      setHost("");
                      setSeverity("");
                      setSort("severity");
                    }}
                  />
                )}
              </FilterBar>
              <WorkspaceSection
                title="Firing"
                meta={firing.length ? String(firing.length) : undefined}
              >
                {firing.length ? (
                  <AlertsTable
                    rows={firing}
                    names={names}
                    startWidth={startWidth}
                    stateColumnWidth={stateColumnWidth}
                    incidents
                    histories={histories}
                    now={data.fixedNow}
                    serverNow={data.serverNow}
                    selected={shownSelection}
                    onSelect={open}
                  />
                ) : (
                  <StateNotice
                    kind="empty"
                    icon={BellSimpleIcon}
                    title={
                      filtered ? "No matching firing alerts" : "Nothing firing"
                    }
                  />
                )}
              </WorkspaceSection>
              {resolved.length > 0 && (
                <WorkspaceSection
                  title="Recently resolved"
                  meta={String(resolved.length)}
                >
                  <AlertsTable
                    rows={resolved}
                    names={names}
                    startWidth={startWidth}
                    stateColumnWidth={stateColumnWidth}
                    resolved
                    incidents
                    histories={histories}
                    now={data.fixedNow}
                    serverNow={data.serverNow}
                    selected={shownSelection}
                    onSelect={open}
                  />
                </WorkspaceSection>
              )}
            </VStack>
          }
          panel={
            current && (
              <EntryPanel
                key={current.subject}
                service={service}
                alert={current}
                data={data}
                onClose={close}
                panelRef={panel}
                backLabel="Back to alerts"
              />
            )
          }
        />
      ) : (
        !opsEventsGap(data) && (
          <StateNotice kind="empty" icon={BellSimpleIcon} title="No alerts" />
        )
      )}
    </OpsPage>
  );
}
