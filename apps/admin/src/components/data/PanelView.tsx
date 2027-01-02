import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { VStack } from "@astryxdesign/core/VStack";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import {
  ArrowClockwiseIcon,
  BarbellIcon,
  CalendarDotsIcon,
  ChartLineIcon,
  ClockIcon,
  DropIcon,
  FireIcon,
  GaugeIcon,
  HeartbeatIcon,
  MoonIcon,
  PathIcon,
  PercentIcon,
  PersonSimpleWalkIcon,
  PulseIcon,
  SneakerMoveIcon,
  StairsIcon,
  WarningCircleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Button } from "@astryxdesign/core/Button";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import { PrivateReaderError } from "../../lib/private-reader-fetch";
import { READER_HOP_TITLES, ReaderNoReplyError } from "../../lib/reader-reach";
import {
  PanelError,
  parsePanel,
  readPanel,
  sharedPanelSession,
  type Panel,
  type PanelMetric,
} from "../../lib/private-reader-panel";
import {
  USUAL_DAYS,
  changeText,
  hasReading,
  panelLevel,
  panelNoun,
  panelValue,
  rangeDays,
  topWeekday,
  usualText,
  type PanelLevel,
} from "../../lib/panel-summary";

import { coverPanel } from "../../lib/cover-panel";
import { useHidePrivate } from "../../lib/hide-private";
import { moveView } from "../../lib/motion";
import { useLiveText } from "../../lib/live-clock";
import { opsSelectionHref, useOpsSelection } from "../observability/selection";
import { SplitPanel, SplitView, useSplitView } from "../astryx/SplitView";
import {
  DataTable,
  DefinitionList,
  EasternClock,
  FactSection,
  Loading,
  LoadingMeta,
  LoadingSkeleton,
  RecordHeader,
  RelativeTime,
  RowTitle,
  SampleBadge,
  StateNotice,
  UnavailablePanel,
  Withheld,
  WorkspacePage,
  WorkspaceSection,
  CoverProvider,
  HiddenBadge,
  PartDown,
  Private,
  type Column,
} from "../workspace/Workspace";
import { dayKey, dayLabel } from "../workspace/format";
import { SessionNotice } from "./DataNotices";
import { PanelChart, PanelSpark, shortDate } from "./PanelChart";
import { useDataSession } from "./useDataSession";
import "./data-workspace.css";
import "./panel.css";

/**
 * One service's panel, drawn from what the service says about itself: only
 * what really arrived. The header says when data last reached the service and
 * how many days of the range hold a reading. Then a tile for every metric that
 * has ever arrived, the chosen one's chart and figures, the metrics that never
 * arrived, and the days, each opening in the right panel.
 *
 * Nothing here names a metric. The labels, units, groups, order and what counts
 * as late all come with the reply (lib/private-reader-panel.ts), so a service
 * changes its page without a change to this site. Nothing fills a gap: a day
 * without a reading reads "Nothing arrived", never a zero.
 *
 * Off (PRIVATE_READER_PANELS_ENABLED unset), the view makes no request. On, it
 * reads everything the service offers once, in memory only, so another range is
 * drawn without another read.
 */

const PANEL_ID = "panel-day-detail";

/** Where a panel lives in this site and what the page calls it. */
export type PanelPlace = {
  service: string;
  title: string;
  path: string;
  initialDay?: string | null;
};

/** The glyphs a service may ask for. Any other name draws the default. */
const GLYPHS: Record<string, Icon | undefined> = {
  steps: SneakerMoveIcon,
  path: PathIcon,
  stairs: StairsIcon,
  flame: FireIcon,
  walk: PersonSimpleWalkIcon,
  moon: MoonIcon,
  scale: BarbellIcon,
  percent: PercentIcon,
  heart: HeartbeatIcon,
  pulse: PulseIcon,
  gauge: GaugeIcon,
  drop: DropIcon,
};
const glyph = ({ icon }: PanelMetric): Icon =>
  (Object.hasOwn(GLYPHS, icon) && GLYPHS[icon]) || ChartLineIcon;

type Read =
  | { status: "loading" }
  | { status: "ready"; data: Panel }
  | { status: "failed"; title: string };

const REFUSED = "Access refused";

function failureTitle(error: unknown, name: string): string {
  if (error instanceof PanelError) return "Unreadable response";
  if (error instanceof PrivateReaderError) {
    if (error.failure === "forbidden" || error.failure === "unauthorized")
      return REFUSED;
    if (error.failure === "malformed") return "Unreadable response";
  }
  // Which hop failed (A-26): only a request that got no reply names ap-mini.
  if (error instanceof ReaderNoReplyError) return READER_HOP_TITLES[error.hop];
  // The reader answered, and what it could not get was this feed.
  return `${name} feed unavailable`;
}

/** The ranges the view offers, in days. */
const RANGES = [7, 30, 90, 365] as const;
type Range = (typeof RANGES)[number];
const DEFAULT_RANGE: Range = 30;
const RANGE_LABELS: Record<Range, string> = {
  7: "7 days",
  30: "30 days",
  90: "90 days",
  365: "1 year",
};

/** The header's line: when data last reached the service, by its own word on
 * whether that is late, and how many days of the range hold a reading. */
function PanelMeta({ data, days }: { data: Panel; days: string[] }) {
  const { at, stale } = data.updated;
  const covered = days.filter((date) => hasReading(data, date)).length;
  return (
    <span className="panel-meta">
      <span className="panel-meta-item">
        <ClockIcon weight="regular" aria-hidden="true" />
        <span>Last update</span>
        {at === null ? (
          <span className="panel-none">Not recorded</span>
        ) : (
          <span className={stale ? "panel-late" : undefined}>
            <RelativeTime value={at} />
            {stale && (
              <WarningCircleIcon
                weight="regular"
                role="img"
                aria-label="Later than expected"
              />
            )}
          </span>
        )}
      </span>
      <span
        className="panel-meta-item"
        title={`${shortDate(days.at(-1)!)} to ${shortDate(days[0]!)}`}
      >
        <CalendarDotsIcon weight="regular" aria-hidden="true" />
        <Private size="note">
          {covered} of {days.length} days
        </Private>
      </span>
    </span>
  );
}

type ReadingRow = { key: string; level: PanelLevel } & Record<string, unknown>;

/** Where a reading stands now. A total is judged by its average day beside
 * it, so its latest is the day that is still filling up. */
const latestText = ({ metric }: PanelLevel) =>
  panelValue(metric, metric.latest!.value);

/** How the range compares with the one before it, or when a reading that
 * stopped arriving was last seen. */
function changeCell({ metric, change, days }: PanelLevel): string | null {
  if (metric.stale || days === 0)
    return `Last on ${shortDate(metric.latest!.date)}`;
  if (change === null) return null;
  const percent = Math.round(Math.abs(change) * 100);
  if (percent === 0) return "About the same";
  return `${change > 0 ? "Up" : "Down"} ${percent}%`;
}

/** Every reading beside the others: its trend, where it stands, its average
 * and its change. Choosing a row draws it in the chart above. */
function ReadingsTable({
  levels,
  days,
  chosen,
  onChoose,
}: {
  levels: PanelLevel[];
  days: string[];
  chosen: PanelLevel;
  onChoose: (key: string) => void;
}) {
  const columns: Column<ReadingRow>[] = [
    {
      key: "reading",
      priority: 0,
      header: "Reading",
      render: ({ level }) => (
        <RowTitle
          icon={glyph(level.metric)}
          kind={level.metric.group}
          title={level.metric.label}
          onSelect={() => onChoose(level.metric.key)}
          isPressed={level === chosen}
        />
      ),
    },
    {
      key: "trend",
      priority: 2,
      header: `Last ${days.length} days`,
      share: 0.45,
      render: ({ level }) => <PanelSpark days={days} metric={level.metric} />,
    },
    {
      key: "latest",
      priority: 1,
      header: "Latest",
      width: 104,
      numeric: true,
      render: ({ level }) => (
        <span className="workspace-figure">
          <Private>{latestText(level)}</Private>
        </span>
      ),
    },
    {
      key: "average",
      priority: 4,
      header: "Average",
      width: 104,
      numeric: true,
      hideBelow: "large",
      render: ({ level }) =>
        level.average === null ? null : (
          <span className="workspace-figure">
            <Private>{panelValue(level.metric, level.average)}</Private>
          </span>
        ),
    },
    {
      key: "change",
      priority: 3,
      header: "Change",
      width: 132,
      align: "end",
      render: ({ level }) => {
        const text = changeCell(level);
        return (
          text && (
            <span title={changeText(level.change, days.length) ?? undefined}>
              <Private size="note">{text}</Private>
            </span>
          )
        );
      },
    },
  ];
  return (
    <DataTable
      tableId="data-panel-readings"
      rows={levels.map((level): ReadingRow => ({
        key: level.metric.key,
        level,
      }))}
      rowKey="key"
      label="Readings"
      noun={["reading", "readings"]}
      columns={columns}
    />
  );
}

/** The chosen reading's figures over the range, each with its day. */
function LevelFacts({ level, days }: { level: PanelLevel; days: string[] }) {
  const { metric, average, high, low } = level;
  if (!high) return null;
  const weekday = metric.kind === "total" ? topWeekday(days, metric) : null;
  const facts: Array<[label: string, value: string, note: string]> = [];
  // A total's average is the chart's own readout.
  if (average !== null && metric.kind === "level")
    facts.push([
      "Average",
      panelValue(metric, average),
      `${level.days} of ${days.length} days`,
    ]);
  facts.push(["Highest", panelValue(metric, high.value), shortDate(high.date)]);
  if (low)
    facts.push(["Lowest", panelValue(metric, low.value), shortDate(low.date)]);
  if (weekday)
    facts.push([
      "Highest weekday",
      weekday.name,
      `${panelValue(metric, weekday.average)} on average`,
    ]);
  return (
    <dl className="panel-facts" aria-label={`${metric.label} over the range`}>
      {facts.map(([label, value, note]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <Private>{value}</Private>
            <span>
              <Private size="date">{note}</Private>
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const LIST = new Intl.ListFormat("en-US", { type: "disjunction" });

type Row = {
  date: string;
  label: string;
  arrived: boolean;
} & Record<string, unknown>;

/** Readings the day table has columns for. The panel holds the rest. */
const TABLE_COLUMNS = 5;
/** Days per page of the table: a month. */
const PAGE_DAYS = 31;

type Selection = Pick<ReturnType<typeof useOpsSelection>, "open" | "selected">;

/** Every day of the range, newest first. A day with nothing reads
 * "Nothing arrived"; one missing a single reading leaves that cell empty. */
function DayTable({
  place,
  data,
  days,
  select,
  isBeside,
}: {
  place: PanelPlace;
  data: Panel;
  days: string[];
  select: Selection;
  isBeside: boolean;
}) {
  const today = useLiveText((now) => dayKey(now), Date.now());
  const [page, setPage] = useState(0);
  const rows = useMemo(
    () =>
      days.map((date): Row => ({
        date,
        arrived: hasReading(data, date),
        label: dayLabel(date, Date.parse(`${today}T16:00:00Z`)),
      })),
    [data, days, today],
  );
  const metrics = useMemo(
    () =>
      data.metrics
        .filter(
          ({ detail, values }) =>
            !detail && days.some((date) => values.has(date)),
        )
        .slice(0, isBeside ? 2 : TABLE_COLUMNS),
    [data, days, isBeside],
  );
  const shown = Math.min(page, Math.ceil(rows.length / PAGE_DAYS) - 1);
  const columns: Column<Row>[] = [
    {
      key: "day",
      priority: 0,
      header: "Day",
      render: (row) => (
        <RowTitle
          kind="Day"
          title={row.label}
          tooltip={row.date}
          {...(row.arrived && {
            href: opsSelectionHref(place.path, "day", row.date),
            onSelect: (trigger: HTMLElement) => select.open(row.date, trigger),
            isPressed: select.selected === row.date,
            controls: select.selected ? PANEL_ID : undefined,
          })}
        />
      ),
    },
    ...metrics.map((metric, index): Column<Row> => ({
      key: metric.key,
      header: metric.label,
      width: 132,
      numeric: true,
      render: (row) => {
        const value = metric.values.get(row.date);
        if (value !== undefined)
          return (
            <span className="workspace-figure">
              <Private>{panelValue(metric, value)}</Private>
            </span>
          );
        if (!row.arrived && index === 0)
          return <span className="panel-none">Nothing arrived</span>;
        return <span className="sr-only">Nothing arrived</span>;
      },
    })),
  ];
  return (
    <DataTable
      tableId="data-panel-days"
      rows={rows.slice(shown * PAGE_DAYS, (shown + 1) * PAGE_DAYS)}
      rowKey="date"
      label={`${place.title} by day`}
      noun={["day", "days"]}
      columns={columns}
      pagination={
        rows.length > PAGE_DAYS
          ? {
              page: shown,
              pageSize: PAGE_DAYS,
              total: rows.length,
              onPageChange: (next) => moveView(() => setPage(next)),
            }
          : undefined
      }
    />
  );
}

/** One day in the right panel: each reading it holds, totals set beside the
 * 30 days before it. */
function DayPanel({
  place,
  day,
  data,
  onClose,
  panelRef,
}: {
  place: PanelPlace;
  day: string;
  data: Panel;
  onClose: () => void;
  panelRef: React.Ref<HTMLElement>;
}) {
  const split = useSplitView();
  const title = dayLabel(day);
  const row = (metric: PanelMetric) => {
    const value = metric.values.get(day);
    if (value === undefined) return [];
    const usual = usualText(metric, day);
    return [
      [
        metric.label,
        <span className="panel-day-value">
          <Private>
            {panelValue(metric, value)}
            {usual && (
              <span title={`Beside the ${USUAL_DAYS} days before`}>
                {usual}
              </span>
            )}
          </Private>
        </span>,
      ] as const,
    ];
  };
  return (
    <SplitPanel
      id={PANEL_ID}
      ref={panelRef}
      tabIndex={-1}
      aria-label={`${title} details`}
      onClose={onClose}
      closeLabel="Close day"
      backLabel={`Back to ${place.title.toLowerCase()}`}
      barEnd={<EasternClock />}
      header={<RecordHeader title={title} level={split ? 2 : 1} />}
    >
      <div className="panel-day">
        {[...new Set(data.metrics.map(({ group }) => group))].map((group) => {
          const items = data.metrics
            .filter((metric) => metric.group === group)
            .flatMap(row);
          return items.length ? (
            <FactSection key={group} title={group} level={split ? 3 : 2}>
              <DefinitionList items={items} label={group} />
            </FactSection>
          ) : null;
        })}
      </div>
    </SplitPanel>
  );
}

// Keep the route and Back history alive while a privacy change replaces the readings.
function useDaySelection(place: PanelPlace) {
  return useOpsSelection(place.initialDay ?? null, {
    path: place.path,
    param: "day",
  });
}

/** Everything under the header, for one range. */
function PanelBody({
  selection,
  place,
  data,
  days,
}: {
  place: PanelPlace;
  data: Panel;
  days: string[];
  selection: ReturnType<typeof useDaySelection>;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const chart = useRef<HTMLDivElement>(null);
  const { selected, open, close, panelRef } = selection;
  const main = data.metrics.filter(({ detail }) => !detail);
  const levels = useMemo(
    () =>
      data.metrics
        .filter(({ detail, latest }) => !detail && latest)
        .map((metric) => panelLevel(data.today, metric, days.length)),
    [data, days.length],
  );
  if (!levels.length)
    return (
      <StateNotice
        kind="empty"
        icon={ChartLineIcon}
        title="No readings yet"
        description="Readings show here once the first ones arrive."
      />
    );
  const level =
    levels.find(({ metric }) => metric.key === chosen) ??
    levels.find((each) => each.days > 0) ??
    levels[0]!;
  const choose = (key: string) => {
    moveView(() => setChosen(key));
    // From a row far down, the chart it changed comes back into view.
    chart.current?.scrollIntoView?.({ block: "nearest" });
  };
  const never = main.filter(({ latest }) => !latest);
  const day = selected && hasReading(data, selected) ? selected : null;
  return (
    <SplitView
      listClassName="panel-list"
      list={
        <div className="panel-body">
          <div ref={chart}>
            <WorkspaceSection
              title={level.metric.label}
              meta={
                level.change !== null && (
                  <Private size="note">
                    {changeText(level.change, days.length)}
                  </Private>
                )
              }
            >
              <PanelChart
                // Another reading or range starts with nothing pointed at.
                key={`${level.metric.key}:${days.length}`}
                days={days}
                level={level}
                metrics={data.metrics}
                onOpen={open}
              />
              <LevelFacts level={level} days={days} />
            </WorkspaceSection>
          </div>
          <WorkspaceSection title="Readings">
            <ReadingsTable
              levels={levels}
              days={days}
              chosen={level}
              onChoose={choose}
            />
          </WorkspaceSection>
          {never.length > 0 && (
            <p className="panel-never">
              Nothing has ever arrived for {LIST.format(never.map(panelNoun))}.
            </p>
          )}
          <WorkspaceSection title="Days">
            <DayTable
              key={days.length}
              place={place}
              data={data}
              days={days}
              select={{ open, selected: day }}
              isBeside={Boolean(day)}
            />
          </WorkspaceSection>
        </div>
      }
      panel={
        day ? (
          <DayPanel
            place={place}
            day={day}
            data={data}
            onClose={close}
            panelRef={panelRef}
          />
        ) : (
          selected && (
            <UnavailablePanel
              id={PANEL_ID}
              title="No readings for this day"
              backLabel={`Back to ${place.title.toLowerCase()}`}
              panelRef={panelRef}
              onClose={close}
            />
          )
        )
      }
    />
  );
}

/** The page's own shape, before or without a reply. Only the reply names
 * readings, so here the chart and both tables have no labels. */
function PanelShape() {
  return (
    <VStack className="panel-list">
      <VStack className="panel-body">
        <WorkspaceSection title="Reading">
          <VStack className="panel-chart-still" />
          <dl className="panel-facts">
            {Array.from({ length: 4 }, (_, fact) => (
              <div key={fact}>
                <dt>
                  <Withheld size="date" />
                </dt>
                <dd>
                  <Withheld />
                  <span>
                    <Withheld size="date" />
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </WorkspaceSection>
        <WorkspaceSection title="Readings">
          <LoadingSkeleton label="readings" rows={8} columns={5} />
        </WorkspaceSection>
        <WorkspaceSection title="Days">
          <LoadingSkeleton label="days" rows={DEFAULT_RANGE} columns={6} />
        </WorkspaceSection>
      </VStack>
    </VStack>
  );
}

/** Something is down: the name of what failed, above the page's own shape. */
function PanelDown({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <PartDown title={title} action={action}>
      <PanelShape />
    </PartDown>
  );
}

/** What was read, or its shape alone while Hide private is on. */
function useShown(data: Panel | null) {
  const hidden = useHidePrivate();
  return useMemo(
    () => (data && hidden ? coverPanel(data) : data),
    [data, hidden],
  );
}

/** The chosen range over what was read. */
function useRange(data: Panel | null) {
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const days = useMemo(
    () => (data ? rangeDays(data.today, range) : null),
    [data, range],
  );
  const change = (next: Range) => moveView(() => setRange(next));
  return { days, menu: <RangeMenu range={range} onChange={change} /> };
}

function RangeMenu({
  range,
  onChange,
}: {
  range: Range;
  onChange: (range: Range) => void;
}) {
  return (
    <SegmentedControl
      label="Range"
      size="sm"
      value={String(range)}
      onChange={(next) => {
        const days = Number(next);
        if ((RANGES as readonly number[]).includes(days))
          onChange(days as Range);
      }}
    >
      {RANGES.map((days) => (
        <SegmentedControlItem
          key={days}
          value={String(days)}
          label={RANGE_LABELS[days]}
        />
      ))}
    </SegmentedControl>
  );
}

function Page({
  place,
  badge,
  actions,
  meta,
  children,
}: {
  place: PanelPlace;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <CoverProvider value={useHidePrivate()}>
      <div className="data-workspace panel-view" data-view={place.service}>
        <WorkspacePage
          title={place.title}
          badge={
            <>
              {badge}
              <HiddenBadge />
            </>
          }
          actions={actions}
          meta={meta}
        >
          {children}
        </WorkspacePage>
      </div>
    </CoverProvider>
  );
}

/** Development: a synthetic panel through the same strict parser, no
 * session. */
function FixturePanel({
  place,
  fixture,
}: {
  place: PanelPlace;
  fixture: unknown;
}) {
  const read = useMemo((): Read => {
    try {
      return { status: "ready", data: parsePanel(fixture, place.service) };
    } catch (error) {
      return { status: "failed", title: failureTitle(error, place.title) };
    }
  }, [fixture, place.service, place.title]);
  const data = useShown(read.status === "ready" ? read.data : null);
  const selection = useDaySelection(place);
  const { days, menu } = useRange(data);
  return (
    <Page
      place={place}
      badge={<SampleBadge from={[]} />}
      meta={days && data && <PanelMeta data={data} days={days} />}
      actions={menu}
    >
      {data && days ? (
        <PanelBody
          selection={selection}
          place={place}
          data={data}
          days={days}
        />
      ) : (
        <PanelDown title="Unreadable response" />
      )}
    </Page>
  );
}

/** Production: the panel:read session, read once. */
function LivePanel({
  place,
  session: injected,
  fetch: fetcher,
}: {
  place: PanelPlace;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
}) {
  const { service, title } = place;
  const [reader] = useState<PrivateReaderSession | null>(
    () =>
      injected ?? (typeof window === "undefined" ? null : sharedPanelSession()),
  );
  const session = useDataSession({
    enabled: true,
    session: reader ?? undefined,
    fetch: fetcher,
  });
  const hidden = useHidePrivate();
  const [read, setRead] = useState<Read & { covered?: boolean }>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);
  const ready = session.status === "ready" && reader !== null;
  useEffect(() => {
    if (!ready || !reader) return;
    const controller = new AbortController();
    setRead({ status: "loading" });
    readPanel(reader, service, {
      fetch: fetcher,
      signal: controller.signal,
      covered: hidden,
    }).then(
      (data) => {
        if (!controller.signal.aborted)
          setRead({ status: "ready", data, covered: hidden });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setRead({ status: "failed", title: failureTitle(error, title) });
      },
    );
    return () => controller.abort();
  }, [
    ready,
    reader,
    service,
    title,
    fetcher,
    session.generation,
    attempt,
    hidden,
  ]);
  // Readings never outlive the session that read them, and a covered reply
  // never stands in for readings once private content shows again.
  const current = ready && read.status === "ready" && read.covered === hidden;
  const shown = current ? read.data : null;
  const selection = useDaySelection(place);
  const { days, menu } = useRange(shown);
  const waiting =
    session.status === "opening" ||
    (ready && !current && read.status !== "failed");
  let body: React.ReactNode;
  if (!ready)
    body = (
      <SessionNotice session={session} label={title.toLowerCase()}>
        <PanelShape />
      </SessionNotice>
    );
  else if (waiting)
    body = (
      <Loading label={title.toLowerCase()}>
        <PanelShape />
      </Loading>
    );
  else if (read.status === "failed")
    body = (
      <PanelDown
        title={read.title}
        action={
          // Another try cannot change a refusal.
          read.title === REFUSED ? undefined : (
            <Button
              label="Try again"
              size="sm"
              variant="secondary"
              icon={<ArrowClockwiseIcon weight="regular" aria-hidden="true" />}
              onClick={() => setAttempt((count) => count + 1)}
            />
          )
        }
      />
    );
  else
    body = days && shown && (
      <PanelBody selection={selection} place={place} data={shown} days={days} />
    );
  return (
    <Page
      place={place}
      meta={
        waiting ? (
          <LoadingMeta />
        ) : (
          days && shown && <PanelMeta data={shown} days={days} />
        )
      }
      actions={(ready || waiting) && menu}
    >
      {body}
    </Page>
  );
}

export function PanelView({
  enabled,
  fixture,
  session,
  fetch: fetcher,
  ...place
}: PanelPlace & {
  /** PRIVATE_READER_ENABLED and PRIVATE_READER_PANELS_ENABLED are both
   * exactly "true" on the server. */
  enabled: boolean;
  /** Development only: a synthetic panel_v1 reply. */
  fixture?: unknown;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
}) {
  if (fixture !== undefined)
    return <FixturePanel place={place} fixture={fixture} />;
  if (!enabled)
    return (
      <Page place={place}>
        <StateNotice
          kind="empty"
          icon={ChartLineIcon}
          title={`${place.title} is off`}
          description="Readings show once the panel reader is on."
        />
      </Page>
    );
  return <LivePanel place={place} session={session} fetch={fetcher} />;
}
