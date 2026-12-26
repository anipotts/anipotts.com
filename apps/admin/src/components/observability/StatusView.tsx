import React, { useEffect, useMemo } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ClockIcon,
  HardDrivesIcon,
  MoonIcon,
  SunIcon,
  TimerIcon,
} from "@phosphor-icons/react";
import {
  opsIsHost,
  opsOrdered,
  opsRenderedCounts,
  opsServices,
  type OpsServiceView,
  type OpsSnapshot,
  type OpsState,
} from "../../lib/ops-v1";
import {
  opsDetailDisk,
  opsDetailText,
  opsHostFacts,
  opsUnverified,
} from "../../lib/ops-view";
import {
  OPS_STRIP_DAYS,
  opsMachines,
  opsNeed,
  opsPaused,
  type OpsHistory,
  type OpsMachine,
} from "../../lib/ops-insights";
import { caseWords } from "../../lib/naming";
import { sentenceCase } from "../../lib/sentence-case";
import { SplitView } from "../astryx/SplitView";
import {
  CELL_WIDTHS,
  DataTable,
  DetailText,
  RelativeTime,
  RowTitle,
  StateBadge,
  StateNotice,
  TitleText,
  WorkspaceSection,
  badgeFor,
  chipWidth,
  leadWidth,
  stateWidth,
  titleWidth,
  type Column,
} from "../workspace/Workspace";
import { secondsText } from "../workspace/format";
import {
  DeviceTile,
  EntryState,
  EntryTile,
  AlertFor,
  LastSuccess,
  NextDue,
  PausedBadge,
  entryKind,
  entryNaming,
  OPS_WIDTHS,
  UnverifiedBadge,
  entryKeep,
} from "./cells";
import { EntryPanel, OPS_PANEL_ID } from "./EntryPanel";
import { OpsPage, useOpsHistories, type OpsData } from "./frame";
import { HealthStrip } from "./HealthStrip";
import { opsAlertRows, type AlertRow } from "./AlertsView";
import { opsSelectionHref, useOpsSelection } from "./selection";

const STATUS_PATH = "/observability/status";

/** The anchor on an entry's Status row or host card. */
export function opsEntryAnchor(id: string) {
  return `entry-${id}`;
}

export function opsEntryHref(id: string) {
  return opsSelectionHref(STATUS_PATH, "entry", id);
}

const stateLabel = (state: OpsState) => badgeFor("ops", state).label;

/**
 * Once the sampler stops, no value is current and none may read as ok:
 * every entry shows as unknown, with what System last reported kept as
 * detail.
 */
function asLastKnown(service: OpsServiceView): OpsServiceView {
  return {
    ...service,
    status: {
      ...service.status,
      state: "unknown",
      detail: service.missingStatus
        ? "No status row from System"
        : `Last known ${stateLabel(service.status.state).toLowerCase()}: ${service.status.detail}`,
    },
    missingStatus: false,
  };
}

/** Services in display order, as last known once the sampler stops. */
export function opsView(snapshot: OpsSnapshot, lastKnown: boolean) {
  const ordered = opsOrdered(opsServices(snapshot));
  return lastKnown ? ordered.map(asLastKnown) : ordered;
}

const detailOf = opsDetailText;

type Row = OpsServiceView & Record<string, unknown>;
type Select = {
  selected: string | null;
  open: (id: string, trigger: HTMLElement) => void;
};

/** What Status knows of an entry's past: its daily strip, and for one that
 * is a problem now, the alert that says since when. */
export type StatusPast = {
  histories: ReadonlyMap<string, OpsHistory> | null;
  alerts: ReadonlyMap<string, AlertRow>;
  serverNow: number;
};
const NO_PAST: StatusPast = {
  histories: null,
  alerts: new Map(),
  serverNow: 0,
};

/** Why an entry is not ok, on at most two lines, ending after a whole word
 * (its full text on hover), then a non-zero exit and how long it has been
 * so. On line 2 (phones, medium) it reads whole. An ok entry says nothing:
 * its dot already did. */
function Reason({
  service,
  past,
  now,
}: {
  service: OpsServiceView;
  past: StatusPast;
  now?: number;
}) {
  if (service.status.state === "ok" && !opsUnverified(service)) return null;
  const exit = service.status.last_exit;
  const alert = past.alerts.get(service.id);
  return (
    <span className="ops-reason">
      <DetailText lines={2}>{detailOf(service)}</DetailText>
      {exit !== null && exit !== 0 && (
        <span className="ops-exit workspace-figure">exit {exit}</span>
      )}
      {alert && (alert.since || alert.startedBefore) && (
        <span className="ops-muted">
          for <AlertFor alert={alert} now={now} serverNow={past.serverNow} />
        </span>
      )}
    </span>
  );
}

/**
 * The Status columns. Beside an open panel the list keeps only the service,
 * its state, its last success and its next run, so nothing scrolls sideways.
 * The service column always keeps room for its longest name (`leadRoom`),
 * and a name that still meets less room wraps rather than losing a word.
 * The detail takes what is left, up to what holds its longest reason on two
 * lines (`reasonWant`); a longer reason ends after a whole word on line 2,
 * its full text on hover.
 */
export function statusColumns(
  {
    narrow,
    now,
    names,
    leadRoom,
    reasonWant,
    stateColumn = OPS_WIDTHS.state,
    past = NO_PAST,
  }: {
    past?: StatusPast;
    narrow: boolean;
    /** The State column's width (opsStateWidth): its widest chip. */
    stateColumn?: number;
    now?: number;
    names: ReadonlyMap<string, string>;
    /** What the service column needs for its longest name (leadWidth). */
    leadRoom: number;
    /** What the detail would like: the longest reason a row that is not ok
     * gives, with its exit code, on two lines (reasonWant). */
    reasonWant: number;
  },
  select: Select,
): Column<Row>[] {
  const lead: Column<Row> = {
    key: "name",
    priority: 0,
    header: "Service",
    // Where the table is too narrow for its longest name, Next run gives
    // way first, then State moves to line 2.
    room: narrow ? undefined : leadRoom,
    render: (row) => {
      const naming = entryNaming(row, names);
      const exception = row.status.state !== "ok" || opsUnverified(row);
      return (
        <RowTitle
          mark={<EntryTile naming={naming} />}
          kind={entryKind(row, naming)}
          title={naming.name}
          // A name two Macs share carries its host in words, device column
          // or not: the tile alone is too small to tell them apart.
          keep={entryKeep(row, names)}
          anchorId={opsEntryAnchor(row.id)}
          href={opsEntryHref(row.id)}
          onSelect={(trigger) => select.open(row.id, trigger)}
          isPressed={select.selected === row.id}
          controls={select.selected === row.id ? OPS_PANEL_ID : undefined}
          tooltip={naming.tooltip}
          mobile={
            exception ? (
              <Reason service={row} past={past} now={now} />
            ) : undefined
          }
          secondary={
            narrow && exception ? (
              <Reason service={row} past={past} now={now} />
            ) : undefined
          }
          end={
            <>
              <LastSuccess service={row} now={now} />
              {naming.device && <DeviceTile device={row.host} />}
            </>
          }
        />
      );
    },
  };
  const state: Column<Row> = {
    key: "state",
    compact: "inline",
    compactLabel: false,
    priority: 1,
    header: "State",
    width: stateColumn,
    yieldOrder: narrow ? undefined : 2,
    render: (row) => <EntryState service={row} cell />,
  };
  const lastSuccess: Column<Row> = {
    key: "last_success",
    priority: 1,
    header: "Last success",
    width: CELL_WIDTHS.time,
    render: (row) => <LastSuccess service={row} now={now} />,
  };
  const next: Column<Row> = {
    key: "next",
    priority: 1,
    header: "Next run",
    width: CELL_WIDTHS.time,
    yieldOrder: 1,
    render: (row) => <NextDue service={row} now={now} />,
  };
  if (narrow)
    return [lead, state, { ...lastSuccess, width: OPS_WIDTHS.lastTime }];
  return [
    lead,
    // Kept at medium too: two services can share a name on two Macs.
    {
      key: "device",
      priority: 1,
      header: <span className="sr-only">Device</span>,
      width: OPS_WIDTHS.tile,
      render: (row) =>
        entryNaming(row).device ? <DeviceTile device={row.host} /> : null,
    },
    state,
    {
      key: "detail",
      compact: "detail",
      compactLabel: false,
      priority: 2,
      header: "Detail",
      share: 0.6,
      // Names never give way to a reason: the reason wraps and clamps.
      reserve: leadRoom,
      want: reasonWant,
      hideBelow: "large",
      render: (row) => <Reason service={row} past={past} now={now} />,
    },
    {
      key: "days",
      priority: 3,
      header: `Last ${OPS_STRIP_DAYS} days`,
      width: OPS_WIDTHS.strip,
      hideBelow: "large",
      render: (row) => (
        <HealthStrip history={past.histories?.get(row.id) ?? null} />
      ),
    },
    lastSuccess,
    next,
  ];
}

/** The State column's width: the widest cell its rows draw, a quiet dot
 * for ok and a chip otherwise ("Unverified" for a check never proven), so a
 * column of dots gives the service names the room. */
export function opsStateWidth(services: readonly OpsServiceView[]): number {
  return stateWidth(
    "ops",
    services
      .filter((service) => !opsUnverified(service) && !opsPaused(service))
      .map((service) => service.status.state),
    [
      ...(services.some(opsUnverified) ? [chipWidth("Unverified")] : []),
      ...(services.some(opsPaused) ? [chipWidth("Paused")] : []),
    ],
  );
}

/** A cell's inset, and the gap before an exit code. */
const REASON_CHROME = 24;
const EXIT_GAP = 8;
/** The most the detail asks for past its even share. */
const REASON_WANT_MAX = 480;

/**
 * The width that holds the longest reason on two lines: each row that is
 * not ok (or never proven), its detail and its exit code (titleWidth errs
 * wide). Two lines of half the text each can still lose up to one word to
 * the wrap, so the longest word is added. The Detail column takes this
 * before its even share when the table has room, never out of the service
 * column's room, so "keepalive export_failed exit 1" reads whole where it
 * fits and ends after a whole word where it does not. Ok rows' details may
 * clamp.
 */
export function reasonWant(services: readonly OpsServiceView[]): number {
  let widest = 0;
  for (const service of services) {
    if (service.status.state === "ok" && !opsUnverified(service)) continue;
    const text = detailOf(service);
    const exit = service.status.last_exit;
    const longestWord = Math.max(
      0,
      ...text.split(/\s+/).map((word) => titleWidth(word)),
    );
    const width =
      titleWidth(text) / 2 +
      longestWord +
      (exit !== null && exit !== 0
        ? EXIT_GAP + titleWidth(`exit ${exit}`)
        : 0) +
      EXIT_GAP +
      titleWidth("for 35d 23h+");
    widest = Math.max(widest, width);
  }
  return widest
    ? Math.min(REASON_WANT_MAX, Math.ceil(REASON_CHROME + widest))
    : 0;
}

/** Non-ok states, most severe first, as the Status summary's order. */
const EXCEPTIONS: readonly OpsState[] = [
  "failing",
  "degraded",
  "stale",
  "unknown",
  "asleep",
];

/** One count chip per non-ok state, and one for entries never proven
 * (Unverified, which is never ok), so the summary never reads all clear
 * while a restore is unproven. They sit on the title line beside the clock
 * (WorkspacePage `status`) and follow every snapshot. An unverified entry counts once, as its row
 * reads. Problems first, then Unverified, then what is only unknown. */
function ExceptionCounts({ services }: { services: OpsServiceView[] }) {
  const unverified = services.filter(opsUnverified).length;
  const paused = services.filter(opsPaused).length;
  const counts = opsRenderedCounts(
    services.filter(
      (service) => !opsUnverified(service) && !opsPaused(service),
    ),
  );
  const shown = EXCEPTIONS.filter((state) => counts[state] > 0);
  if (!shown.length && !unverified && !paused) return null;
  const chip = (state: OpsState) => {
    const badge = badgeFor("ops", state);
    const Glyph = badge.icon;
    return (
      <li key={state}>
        <StateBadge
          tone={badge.tone}
          label={`${counts[state]} ${badge.label}`}
          icon={
            Glyph ? (
              <Glyph
                weight="regular"
                aria-hidden="true"
                className="workspace-state-mark"
              />
            ) : undefined
          }
        />
      </li>
    );
  };
  const problem = (state: OpsState) =>
    state === "failing" || state === "degraded" || state === "stale";
  return (
    <ul className="ops-counts" aria-label="Not ok">
      {shown.filter(problem).map(chip)}
      {unverified > 0 && (
        <li key="unverified">
          <UnverifiedBadge count={unverified} />
        </li>
      )}
      {shown.filter((state) => !problem(state)).map(chip)}
      {paused > 0 && (
        <li key="paused">
          <PausedBadge count={paused} />
        </li>
      )}
    </ul>
  );
}

/** A plain click opens in place; a modified one stays the browser's. */
function follow(event: React.MouseEvent, open: () => void) {
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  )
    return;
  event.preventDefault();
  open();
}

/** A machine as a card: a 28px tile and two lines that open its panel, then
 * its own checks. */
function Card({
  id,
  tile,
  title,
  keep,
  state,
  meta,
  end,
  tooltip,
  select,
  anchor,
  children,
}: {
  children?: React.ReactNode;
  id: string;
  tile: React.ReactNode;
  title: string;
  /** The end of `title` that stays whole (TitleText). */
  keep?: string;
  state: React.ReactNode;
  meta: React.ReactNode;
  end?: React.ReactNode;
  tooltip: string;
  select: Select;
  anchor?: string;
}) {
  const open = select.selected === id;
  return (
    <li className="ops-card" id={anchor} data-open={open ? "true" : undefined}>
      <a
        href={opsEntryHref(id)}
        className="ops-card-link"
        title={tooltip}
        aria-current={open ? "true" : undefined}
        aria-controls={open ? OPS_PANEL_ID : undefined}
        onClick={(event) =>
          follow(event, () => select.open(id, event.currentTarget))
        }
      >
        <span className="ops-card-tile">{tile}</span>
        <span className="ops-card-body">
          <span className="ops-card-line">
            <TitleText title={title} keep={keep} className="ops-card-title" />
            <span className="ops-card-state">{state}</span>
          </span>
          <span className="ops-card-line ops-card-meta">
            <span className="ops-card-facts">{meta}</span>
            {end && <span className="ops-card-end">{end}</span>}
          </span>
        </span>
      </a>
      {children}
    </li>
  );
}

/** A fact on a card's second line: a muted glyph and its value. */
function Fact({
  icon: Glyph,
  label,
  children,
}: {
  icon: typeof ClockIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <span className="ops-fact" title={label}>
      <Glyph weight="regular" aria-hidden="true" />
      <span className="sr-only">{label}: </span>
      {children}
    </span>
  );
}

/** Disk use as a figure and a small meter in the host's own tone. */
function Disk({ percent, state }: { percent: number; state: OpsState }) {
  return (
    <Fact icon={HardDrivesIcon} label="Disk used">
      <span className="workspace-figure">{percent}%</span>
      <span
        className="ops-meter"
        data-tone={badgeFor("ops", state).tone}
        aria-hidden="true"
      >
        <span style={{ inlineSize: `${percent}%` }} />
      </span>
    </Fact>
  );
}

/** One of a machine's checks as a line on its card: its state's mark, its
 * name and what System says, opening its own panel. */
function Check({ check, select }: { check: OpsServiceView; select: Select }) {
  const { name } = entryNaming(check);
  const open = select.selected === check.id;
  return (
    <li id={opsEntryAnchor(check.id)}>
      <a
        href={opsEntryHref(check.id)}
        className="ops-check"
        data-row-link=""
        title={`${detailOf(check)}\n${check.id}`}
        aria-current={open ? "true" : undefined}
        aria-controls={open ? OPS_PANEL_ID : undefined}
        onClick={(event) =>
          follow(event, () => select.open(check.id, event.currentTarget))
        }
      >
        <span className="ops-check-name">{checkName(name, check.host)}</span>
        <span className="ops-check-detail">{detailOf(check)}</span>
        <EntryState service={check} cell />
      </a>
    </li>
  );
}

/** The card already names the machine, so its checks do not: "mini CI
 * capacity" on ap-mini reads "CI capacity". */
export function checkName(name: string, host: string): string {
  const own = [host, host.replace(/^ap-/, "")];
  const words = name.split(" ");
  if (words.length > 1 && own.includes(words[0]!.toLowerCase())) words.shift();
  return sentenceCase(caseWords(words.join(" ")));
}

/** Each machine as a card: the device, its state, disk, whether it is
 * awake, its uptime and how long ago it was sampled, then its own checks
 * (its drive, its network, its CI), so a machine's health reads in one
 * place. */
function Machines({
  machines,
  now,
  select,
}: {
  machines: OpsMachine[];
  now?: number;
  select: Select;
}) {
  if (!machines.length) return null;
  return (
    <WorkspaceSection title="Machines">
      <ul className="ops-cards ops-hosts" aria-label="Machines">
        {machines.map(({ host, machine, checks }) => {
          // A check whose machine sends no row of its own stands as a card.
          const [lead, ...rest] = machine ? [machine, ...checks] : checks;
          if (!lead) return null;
          const naming = entryNaming(lead);
          const facts = opsHostFacts(lead);
          return (
            <Card
              key={host}
              id={lead.id}
              anchor={opsEntryAnchor(lead.id)}
              select={select}
              tile={<EntryTile naming={naming} size={28} />}
              title={naming.name}
              tooltip={`${detailOf(lead)}\n${lead.id}`}
              state={<EntryState service={lead} cell />}
              meta={
                <>
                  {facts.disk !== null && (
                    <Disk percent={facts.disk} state={lead.status.state} />
                  )}
                  {facts.awake !== null && (
                    <Fact icon={facts.awake ? SunIcon : MoonIcon} label="Awake">
                      {facts.awake ? "Awake" : "Asleep"}
                    </Fact>
                  )}
                  {facts.uptimeS !== null && (
                    <Fact icon={TimerIcon} label="Uptime">
                      <span className="workspace-figure">
                        {secondsText(facts.uptimeS)}
                      </span>
                    </Fact>
                  )}
                  {(facts.disk === null ||
                    opsDetailDisk(lead.status.detail) === null) && (
                    <span className="ops-card-detail">{detailOf(lead)}</span>
                  )}
                </>
              }
              end={
                facts.sampledAt ? (
                  <Fact icon={ClockIcon} label="Sampled">
                    <RelativeTime value={facts.sampledAt} now={now} />
                  </Fact>
                ) : undefined
              }
            >
              {rest.length > 0 && (
                <ul className="ops-checks" aria-label={`${naming.name} checks`}>
                  {rest.map((check) => (
                    <Check key={check.id} check={check} select={select} />
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </ul>
    </WorkspaceSection>
  );
}

/** A link into Status lands on its row: scrolled to, tinted for a moment
 * and focused. The rows draw only once the snapshot arrives, so the browser
 * cannot do this on load. */
function useAnchorLanding(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    const still = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView?.({
      block: "center",
      behavior: still ? "auto" : "smooth",
    });
    const landed = target.closest("tr") ?? target;
    landed.setAttribute("data-landed", "");
    target
      .querySelector<HTMLElement>(
        ".workspace-row-link, .ops-card-link, .ops-check",
      )
      ?.focus({ preventScroll: true });
    const timer = setTimeout(
      () => landed.setAttribute("data-landed", "past"),
      2400,
    );
    return () => clearTimeout(timer);
  }, [ready]);
}

/** Status's own groups: what needs the owner first, what is off on purpose
 * last, and System's groups between them. A key System could send is never
 * one of these. */
const NEED_GROUPS = {
  attention: ":attention",
  unproven: ":unproven",
  paused: ":paused",
} as const;
const GROUP_TITLES: Readonly<Record<string, string>> = {
  [NEED_GROUPS.attention]: "Needs attention",
  [NEED_GROUPS.unproven]: "Nothing to judge yet",
  [NEED_GROUPS.paused]: "Paused on purpose",
};
const SEVERITY: readonly OpsState[] = ["failing", "degraded", "stale"];

const statusGroup = (service: OpsServiceView) => {
  const need = opsNeed(service);
  return need === "none" ? service.group : NEED_GROUPS[need];
};

/** Rows in reading order: the worst first, the longest-running first among
 * equals; System's own order for everything else. */
export function statusRows(
  services: readonly OpsServiceView[],
  alerts: ReadonlyMap<string, AlertRow>,
): OpsServiceView[] {
  const place = { attention: 0, unproven: 1, none: 2, paused: 3 } as const;
  const began = (service: OpsServiceView) => {
    const alert = alerts.get(service.id);
    return alert?.since ?? alert?.startedBefore ?? "9";
  };
  return services
    .map((service, index) => ({ service, index, need: opsNeed(service) }))
    .sort((a, b) => {
      if (a.need !== b.need) return place[a.need] - place[b.need];
      if (a.need !== "attention") return a.index - b.index;
      return (
        SEVERITY.indexOf(a.service.status.state) -
          SEVERITY.indexOf(b.service.status.state) ||
        began(a.service).localeCompare(began(b.service)) ||
        a.index - b.index
      );
    })
    .map(({ service }) => service);
}

function StatusList({
  past,
  stopped,
  services,
  now,
  select,
  panelOpen,
  names,
}: {
  past: StatusPast;
  /** The sampler stopped, so nothing is judged and nothing is sorted out. */
  stopped: boolean;
  services: OpsServiceView[];
  now?: number;
  select: Select;
  panelOpen: boolean;
  /** Names two entries share, with their host. */
  names: ReadonlyMap<string, string>;
}) {
  // An open panel sits beside the list from 960px, and below that the list
  // steps aside (styles/shell.css), so whenever a panel is open the list
  // that shows is the short one. Decided without measuring, the server
  // writes the layout the browser keeps.
  const narrow = panelOpen;
  const machines = useMemo(() => opsMachines(services), [services]);
  const rows = useMemo(() => {
    const entries = services.filter((service) => !opsIsHost(service));
    return (stopped ? entries : statusRows(entries, past.alerts)) as Row[];
  }, [services, stopped, past.alerts]);
  // The detail's reserve is for the names rows draw, a shared name's host
  // included.
  const leadRoom = useMemo(
    () =>
      leadWidth(
        services
          .filter((service) => !opsIsHost(service))
          .map((service) => entryNaming(service, names).name),
      ),
    [services, names],
  );
  const want = useMemo(() => reasonWant(rows), [rows]);
  const stateColumn = useMemo(() => opsStateWidth(rows), [rows]);
  const columns = statusColumns(
    { narrow, now, names, leadRoom, reasonWant: want, stateColumn, past },
    select,
  );
  useAnchorLanding(services.length > 0);
  return (
    <VStack gap={6}>
      <Machines machines={machines} now={now} select={select} />
      {rows.length ? (
        <DataTable
          tableId="ops-status"
          rows={rows}
          columns={columns}
          rowKey="id"
          label="Status entries"
          noun={["entry", "entries"]}
          footer={false}
          groupBy={stopped ? (row) => row.group : statusGroup}
          groupLabel={(key) => GROUP_TITLES[key] ?? sentenceCase(key)}
        />
      ) : (
        <StateNotice kind="empty" title="No services in the catalog" />
      )}
    </VStack>
  );
}

export function StatusView({
  data,
  initial,
}: {
  data: OpsData;
  initial: string | null;
}) {
  const services = useMemo(
    () => (data.snapshot ? opsView(data.snapshot, data.stopped) : []),
    [data.snapshot, data.stopped],
  );
  const histories = useOpsHistories(data);
  const past = useMemo(
    (): StatusPast => ({
      histories,
      alerts: new Map(
        (histories ? opsAlertRows(data.events, data.snapshot) : [])
          .filter((alert) => alert.status === "firing")
          .map((alert) => [alert.subject, alert]),
      ),
      serverNow: data.serverNow,
    }),
    // A new history is a new read of the same events and snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [histories, data.snapshot, data.serverNow],
  );
  const { selected, open, close, panel } = useOpsSelection(initial, {
    path: STATUS_PATH,
    param: "entry",
  });
  const current = selected
    ? (services.find((service) => service.id === selected) ?? null)
    : null;
  const select = { selected: current ? selected : null, open };
  return (
    <OpsPage
      data={data}
      view="status"
      count={services.length}
      retained
      status={!data.stopped && <ExceptionCounts services={services} />}
    >
      <SplitView
        className="ops-split"
        list={
          <StatusList
            past={past}
            stopped={data.stopped}
            services={services}
            now={data.fixedNow}
            select={select}
            panelOpen={Boolean(current)}
            names={data.names}
          />
        }
        panel={
          current && (
            <EntryPanel
              key={current.id}
              service={current}
              data={data}
              onClose={close}
              panelRef={panel}
              backLabel="Back to status"
            />
          )
        }
      />
    </OpsPage>
  );
}
