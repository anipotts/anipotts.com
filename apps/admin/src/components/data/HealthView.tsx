import React, { useEffect, useMemo, useState } from "react";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import {
  ArrowClockwiseIcon,
  BarbellIcon,
  CalendarDotsIcon,
  DropIcon,
  EyeSlashIcon,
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
  type Icon,
} from "@phosphor-icons/react";
import { Button } from "@astryxdesign/core/Button";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import { PrivateReaderError } from "../../lib/private-reader-fetch";
import { READER_HOP_TITLES, ReaderNoReplyError } from "../../lib/reader-reach";
import {
  HEALTH_DEFAULT_RANGE,
  HEALTH_RANGES,
  HEALTH_READ_DAYS,
  HealthDailyError,
  parseHealthDaily,
  readHealthDaily,
  sharedHealthSession,
  type HealthDaily,
  type HealthDay,
  type HealthMetricKey,
  type HealthRange,
} from "../../lib/private-reader-health";
import {
  HEALTH_DETAILS,
  HEALTH_METRICS,
  USUAL_DAYS,
  changeText,
  hasReading,
  healthFigure,
  healthLevel,
  healthValue,
  rangeDays,
  topWeekday,
  usualText,
  type HealthLevel,
  type HealthMetric,
  type RangeDay,
} from "../../lib/health-summary";
import {
  HEALTH_INGEST_ID,
  HEALTH_METRIC_LABELS,
  HEALTH_METRICS_ID,
  healthMetricsCheck,
  type HealthMetricName,
} from "../../lib/health-metrics";

import { opsServices } from "../../lib/ops-v1";
import { useHidePrivate } from "../../lib/hide-private";
import { moveView } from "../../lib/motion";
import { useLiveText } from "../../lib/live-clock";
import { useOpsData, type OpsViewProps } from "../observability/frame";
import { LastSuccess } from "../observability/cells";
import {
  opsSelectionHref,
  opsSelectionParam,
  useOpsSelection,
} from "../observability/selection";
import { SplitPanel, SplitView, useSplitView } from "../astryx/SplitView";
import { BrandTile } from "../BrandTile";
import {
  DataTable,
  DefinitionList,
  EasternClock,
  FactSection,
  FilterMenu,
  LoadingSkeleton,
  RecordHeader,
  RowTitle,
  SampleBadge,
  StateBadge,
  StateNotice,
  WorkspacePage,
  WorkspaceSection,
  type Column,
} from "../workspace/Workspace";
import { dayKey, dayLabel } from "../workspace/format";
import { DataSessionControl, SessionNotice } from "./DataNotices";
import { HealthChart, HealthSpark, shortDate } from "./HealthChart";
import { useDataSession } from "./useDataSession";
import "./data-workspace.css";
import "./health.css";

/**
 * Data Health: only what really arrived. The header says when the phone last
 * synced, what the metric check says is missing (health.ingest and
 * health.metrics in the ops snapshot, lib/health-metrics.ts) and how many
 * days of the range hold a reading. Then a tile for every reading that has
 * ever arrived, the chosen one's chart and figures, the readings that never
 * arrived, and the days, each opening in the right panel.
 *
 * System filters out test data before it serves a day. Nothing here fills a
 * gap: a day without a reading reads "Nothing arrived", never a zero.
 *
 * Off (PRIVATE_READER_HEALTH_ENABLED unset), the view keeps the last phone
 * sync and the metric check from ops, and makes no health request. On, it
 * reads through its own health:read session (lib/private-reader-health.ts),
 * memory only: everything System serves once, so a range is drawn from
 * memory.
 */

const HEALTH_PATH = "/data/health";
const PANEL_ID = "health-day-detail";

const GLYPHS: Partial<Record<HealthMetricKey, Icon>> = {
  steps: SneakerMoveIcon,
  distance_mi: PathIcon,
  flights: StairsIcon,
  active_kcal: FireIcon,
  walking_speed_mph: PersonSimpleWalkIcon,
  sleep_h: MoonIcon,
  weight_lbs: BarbellIcon,
  body_fat_pct: PercentIcon,
  hr_avg_bpm: HeartbeatIcon,
  resting_hr_bpm: PulseIcon,
  hrv_avg_ms: GaugeIcon,
  spo2_avg_pct: DropIcon,
};

type Read =
  | { status: "loading" }
  | { status: "ready"; data: HealthDaily }
  | { status: "failed"; title: string };

const REFUSED = "Access refused";

function failureTitle(error: unknown): string {
  if (error instanceof HealthDailyError) return "Unreadable response";
  if (error instanceof PrivateReaderError) {
    if (error.failure === "forbidden" || error.failure === "unauthorized")
      return REFUSED;
    if (error.failure === "malformed") return "Unreadable response";
  }
  // Which hop failed (A-26): only a request that got no reply names ap-mini.
  if (error instanceof ReaderNoReplyError) return READER_HOP_TITLES[error.hop];
  return READER_HOP_TITLES.reader;
}

const RANGE_LABELS: Record<HealthRange, string> = {
  7: "7 days",
  30: "30 days",
  90: "90 days",
  365: "1 year",
};

/** The glyph for a metric health.metrics names, where the table has one. */
const METRIC_GLYPHS: Partial<Record<HealthMetricName, Icon>> = {
  steps: SneakerMoveIcon,
  weight: BarbellIcon,
};

/** Not recorded: no snapshot, no health.ingest row or success in it, or a
 * sampler that stopped, whose last known time may no longer be current. */
function PhoneSyncUnrecorded() {
  return <span className="health-none">Not recorded</span>;
}

/**
 * The last phone sync: health.ingest's `last_success_at`, System's arrival
 * marker (a push that parsed at least one metric), judged against its own
 * budget as every sync is. Without ops it reads "Not recorded".
 */
function PhoneSync({ ops }: { ops?: OpsViewProps }) {
  return (
    <span className="health-meta-item" title={HEALTH_INGEST_ID}>
      <BrandTile id="ap-phone" kind="device" size={20} label="ap-phone" />
      <span>Last phone sync</span>
      {opsReadable(ops) ? <PhoneSyncTime ops={ops} /> : <PhoneSyncUnrecorded />}
    </span>
  );
}

function PhoneSyncTime({ ops }: { ops: OpsViewProps }) {
  const { snapshot, stopped, fixedNow } = useOpsData(ops, false);
  const row = snapshot
    ? opsServices(snapshot).find((service) => service.id === HEALTH_INGEST_ID)
    : undefined;
  if (!row || row.missingStatus || stopped || !row.status.last_success_at)
    return <PhoneSyncUnrecorded />;
  return <LastSuccess service={row} now={fixedNow} />;
}

/**
 * What health.metrics says: each expected metric that has not arrived in
 * the last 24 hours, or that the check is not current. Nothing when every
 * metric arrived or System lists no such check. Read from the ops snapshot
 * (the ops reader's gate, or the development fixture).
 */
function MetricsCheck({ ops }: { ops: OpsViewProps }) {
  const { snapshot, stopped } = useOpsData(ops, false);
  const check = snapshot ? healthMetricsCheck(snapshot, stopped) : null;
  if (!check || check.kind === "ok") return null;
  if (check.kind === "not_checked")
    return (
      <span className="health-meta-item" title={HEALTH_METRICS_ID}>
        <CalendarDotsIcon weight="regular" aria-hidden="true" />
        <span>Metric arrivals</span>
        <span className="health-none">Not checked</span>
      </span>
    );
  return (
    <>
      {check.state !== "ok" && (
        <span className="health-meta-item" title={HEALTH_METRICS_ID}>
          <StateBadge domain="ops" state={check.state} />
        </span>
      )}
      {check.metrics.map((name) => {
        const Glyph = METRIC_GLYPHS[name] ?? CalendarDotsIcon;
        return (
          <span
            key={name}
            className="health-meta-item"
            title={HEALTH_METRICS_ID}
          >
            <Glyph weight="regular" aria-hidden="true" />
            <span>
              {HEALTH_METRIC_LABELS[name]} not arrived in the last 24h
            </span>
          </span>
        );
      })}
    </>
  );
}

/** Whether an ops fixture lists the health.metrics check, so the page
 * draws something from it. */
const listsMetricsCheck = (fixture: unknown) =>
  Array.isArray((fixture as { catalog?: unknown } | undefined)?.catalog) &&
  (fixture as { catalog: Array<{ id?: unknown }> }).catalog.some(
    (entry) => entry?.id === HEALTH_METRICS_ID,
  );

const opsReadable = (ops?: OpsViewProps): ops is OpsViewProps =>
  Boolean(ops && (ops.enabled || ops.fixture !== undefined));

/** The collection facts every Health view leads with: the last phone
 * sync, then what the per-metric check says, when ops can be read. */
function CollectionFacts({ ops }: { ops?: OpsViewProps }) {
  return (
    <>
      <PhoneSync ops={ops} />
      {opsReadable(ops) && <MetricsCheck ops={ops} />}
    </>
  );
}

/** The header's line: the last phone sync and what has not arrived (from
 * ops), and how many days of the range hold a reading. */
function HealthMeta({ days, ops }: { days: RangeDay[]; ops?: OpsViewProps }) {
  const covered = days.filter(({ item }) => hasReading(item)).length;
  return (
    <span className="health-meta">
      <CollectionFacts ops={ops} />
      <span
        className="health-meta-item"
        title={`${shortDate(days.at(-1)!.date)} to ${shortDate(days[0]!.date)}`}
      >
        <CalendarDotsIcon weight="regular" aria-hidden="true" />
        <span>
          {covered} of {days.length} days
        </span>
      </span>
    </span>
  );
}

/** One reading's tile: what it stands at, how that compares with the range
 * before, and its trend. A reading that stopped arriving keeps its last value
 * and says when that was. Choosing it draws its chart. */
function MetricTile({
  level,
  days,
  isChosen,
  onChoose,
}: {
  level: HealthLevel;
  days: RangeDay[];
  isChosen: boolean;
  onChoose: () => void;
}) {
  const { metric, average, latest } = level;
  const Glyph = GLYPHS[metric.key] ?? HeartbeatIcon;
  // A total is judged by its average day, a level by where it stands.
  const daily = metric.kind === "total" && average !== null;
  const value = daily ? average : latest!.value;
  const unit = [metric.unit, daily && "a day"].filter(Boolean).join(" ");
  const note =
    level.days === 0
      ? `Last on ${shortDate(latest!.date)}`
      : (changeText(level.change, days.length) ??
        (daily
          ? `${level.days} of ${days.length} days`
          : shortDate(latest!.date)));
  return (
    <button
      type="button"
      className="health-tile"
      aria-pressed={isChosen}
      data-quiet={level.days === 0 || undefined}
      onClick={onChoose}
    >
      <span className="health-tile-name">
        <Glyph weight="regular" aria-hidden="true" />
        {metric.label}
      </span>
      <span className="health-tile-value">
        {healthFigure(metric, value)}
        {unit && <span>{unit}</span>}
      </span>
      <span className="health-tile-note">{note}</span>
      <HealthSpark days={days} metric={metric} />
    </button>
  );
}

/** The chosen reading's figures over the range, each with its day. */
function LevelFacts({ level, days }: { level: HealthLevel; days: RangeDay[] }) {
  const { metric, average, high, low } = level;
  if (!high) return null;
  const weekday = metric.kind === "total" ? topWeekday(days, metric.key) : null;
  const facts: Array<[label: string, value: string, note: string]> = [];
  if (average !== null)
    facts.push([
      metric.kind === "total" ? "Average day" : "Average",
      healthValue(metric, average),
      `${level.days} of ${days.length} days`,
    ]);
  facts.push([
    "Highest",
    healthValue(metric, high.value),
    shortDate(high.date),
  ]);
  if (low)
    facts.push(["Lowest", healthValue(metric, low.value), shortDate(low.date)]);
  if (weekday)
    facts.push([
      "Highest weekday",
      weekday.name,
      `${healthValue(metric, weekday.average)} on average`,
    ]);
  return (
    <dl className="health-facts" aria-label={`${metric.label} over the range`}>
      {facts.map(([label, value, note]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value}
            <span>{note}</span>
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
  item: HealthDay | null;
} & Record<string, unknown>;

/** Readings the day table has columns for. The panel holds the rest. */
const TABLE_COLUMNS = 5;
/** Days per page of the table: a month. */
const PAGE_DAYS = 31;

type Selection = Pick<ReturnType<typeof useOpsSelection>, "open" | "selected">;

/** Every day of the range, newest first. A day System has nothing for reads
 * "Nothing arrived"; one missing a single reading leaves that cell empty. */
function HealthTable({
  days,
  select,
  isBeside,
}: {
  days: RangeDay[];
  select: Selection;
  isBeside: boolean;
}) {
  const today = useLiveText((now) => dayKey(now), Date.now());
  const [page, setPage] = useState(0);
  const rows = useMemo(
    () =>
      days.map(({ date, item }): Row => ({
        date,
        item: hasReading(item) ? item : null,
        label: dayLabel(date, Date.parse(`${today}T16:00:00Z`)),
      })),
    [days, today],
  );
  const metrics = useMemo(
    () =>
      HEALTH_METRICS.filter(({ key }) =>
        days.some(({ item }) => (item?.[key] ?? null) !== null),
      ).slice(0, isBeside ? 2 : TABLE_COLUMNS),
    [days, isBeside],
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
          {...(row.item && {
            href: opsSelectionHref(HEALTH_PATH, "day", row.date),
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
      compact: index === 0 ? "trailing" : "inline",
      compactLabel: index > 0,
      yieldOrder: metrics.length - index,
      render: (row) => {
        const value = row.item?.[metric.key] ?? null;
        if (value !== null)
          return (
            <span className="workspace-figure">
              {healthValue(metric, value)}
            </span>
          );
        if (!row.item && index === 0)
          return <span className="health-none">Nothing arrived</span>;
        return <span className="sr-only">Nothing arrived</span>;
      },
    })),
  ];
  return (
    <DataTable
      tableId="data-health-days"
      rows={rows.slice(shown * PAGE_DAYS, (shown + 1) * PAGE_DAYS)}
      rowKey="date"
      label="Health by day"
      noun={["day", "days"]}
      footer={false}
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

const GROUPS = ["Movement", "Sleep", "Body", "Heart"] as const;

/** One day in the right panel: each reading it holds, totals set beside the
 * 30 days before it. */
function DayPanel({
  day,
  data,
  onClose,
  panelRef,
}: {
  day: HealthDay;
  data: HealthDaily;
  onClose: () => void;
  panelRef: React.Ref<HTMLElement>;
}) {
  const split = useSplitView();
  const title = dayLabel(day.date);
  const row = (metric: HealthMetric) => {
    const value = day[metric.key];
    if (value === null) return [];
    const usual = usualText(data.items, metric, day);
    return [
      [
        metric.label,
        <span className="health-day-value">
          {healthValue(metric, value)}
          {usual && (
            <span title={`Beside the ${USUAL_DAYS} days before`}>{usual}</span>
          )}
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
      backLabel="Back to health"
      barEnd={<EasternClock />}
      header={<RecordHeader title={title} level={split ? 2 : 1} />}
    >
      <div className="health-day">
        {GROUPS.map((group) => {
          const items = [...HEALTH_METRICS, ...HEALTH_DETAILS]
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

/** Everything under the header, for one range. */
function HealthBody({ data, days }: { data: HealthDaily; days: RangeDay[] }) {
  const [chosen, setChosen] = useState<HealthMetricKey | null>(null);
  const { selected, open, close, panel } = useOpsSelection(
    // Read once the page is live: the server draws no day.
    typeof window === "undefined"
      ? null
      : opsSelectionParam(window.location.search, "day"),
    { path: HEALTH_PATH, param: "day" },
  );
  const levels = useMemo(
    () =>
      HEALTH_METRICS.filter(({ key }) => data.latest[key]).map((metric) =>
        healthLevel(data, metric, days.length),
      ),
    [data, days.length],
  );
  if (!levels.length)
    return (
      <StateNotice
        kind="empty"
        icon={HeartbeatIcon}
        title="No health readings yet"
        description="Readings show here after the phone's next sync."
      />
    );
  const level =
    levels.find(({ metric }) => metric.key === chosen) ??
    levels.find((each) => each.days > 0) ??
    levels[0]!;
  const never = HEALTH_METRICS.filter(({ key }) => !data.latest[key]);
  const day = data.items.find(
    (item) => item.date === selected && hasReading(item),
  );
  return (
    <SplitView
      listClassName="health-list"
      list={
        <div className="health-body">
          <div className="health-tiles" role="group" aria-label="Readings">
            {levels.map((each) => (
              <MetricTile
                key={each.metric.key}
                level={each}
                days={days}
                isChosen={each === level}
                onChoose={() => moveView(() => setChosen(each.metric.key))}
              />
            ))}
          </div>
          <WorkspaceSection
            title={level.metric.label}
            meta={changeText(level.change, days.length)}
          >
            <HealthChart
              // Another reading or range starts with nothing pointed at.
              key={`${level.metric.key}:${days.length}`}
              days={days}
              metric={level.metric}
              onOpen={open}
            />
            <LevelFacts level={level} days={days} />
          </WorkspaceSection>
          {never.length > 0 && (
            <p className="health-never">
              Nothing has ever arrived for{" "}
              {LIST.format(never.map(({ noun }) => noun))}.
            </p>
          )}
          <WorkspaceSection title="Days">
            <HealthTable
              key={days.length}
              days={days}
              select={{ open, selected: day ? selected : null }}
              isBeside={Boolean(day)}
            />
          </WorkspaceSection>
        </div>
      }
      panel={
        day && (
          <DayPanel day={day} data={data} onClose={close} panelRef={panel} />
        )
      }
    />
  );
}

/** Private content leaves the page while Hide private is on. */
function HiddenHealth() {
  return (
    <StateNotice
      kind="empty"
      icon={EyeSlashIcon}
      title="Health is hidden"
      description="Turn off Hide private in the sidebar to see it."
    />
  );
}

/** The synthetic development summary, read through the same strict parser. */
function fixtureRead(fixture: unknown): HealthDaily {
  const envelope = (fixture ?? {}) as { data?: object };
  return parseHealthDaily(
    { ...envelope, data: { ...envelope.data, days: HEALTH_READ_DAYS } },
    HEALTH_READ_DAYS,
  );
}

/** The chosen range over what was read. */
function useRange(data: HealthDaily | null) {
  const [range, setRange] = useState<HealthRange>(HEALTH_DEFAULT_RANGE);
  const days = useMemo(
    () => (data ? rangeDays(data, range) : null),
    [data, range],
  );
  const change = (next: HealthRange) => moveView(() => setRange(next));
  return { days, menu: <RangeMenu range={range} onChange={change} /> };
}

function RangeMenu({
  range,
  onChange,
}: {
  range: HealthRange;
  onChange: (range: HealthRange) => void;
}) {
  return (
    <FilterMenu
      label="Range"
      icon={CalendarDotsIcon}
      value={RANGE_LABELS[range]}
      isActive={range !== HEALTH_DEFAULT_RANGE}
    >
      <DropdownMenuRadioGroup
        label="Range"
        value={String(range)}
        onChange={(next) => {
          const days = Number(next);
          if ((HEALTH_RANGES as readonly number[]).includes(days))
            onChange(days as HealthRange);
        }}
      >
        {HEALTH_RANGES.map((days) => (
          <DropdownMenuRadioItem
            key={days}
            value={String(days)}
            label={RANGE_LABELS[days]}
          />
        ))}
      </DropdownMenuRadioGroup>
    </FilterMenu>
  );
}

function Page({
  badge,
  actions,
  meta,
  children,
}: {
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="data-workspace health-view" data-view="health">
      <WorkspacePage title="Health" badge={badge} actions={actions} meta={meta}>
        {children}
      </WorkspacePage>
    </div>
  );
}

/** Development: the synthetic summary, no session. */
function FixtureHealth({
  fixture,
  ops,
}: {
  fixture: unknown;
  ops?: OpsViewProps;
}) {
  const hidden = useHidePrivate();
  const read = useMemo((): Read => {
    try {
      return { status: "ready", data: fixtureRead(fixture) };
    } catch (error) {
      return { status: "failed", title: failureTitle(error) };
    }
  }, [fixture]);
  const data = read.status === "ready" ? read.data : null;
  const { days, menu } = useRange(data);
  return (
    <Page
      // The days are the synthetic sample; only the metric check can come
      // from a replayed snapshot.
      badge={
        <SampleBadge
          from={listsMetricsCheck(ops?.fixture) ? ["snapshot"] : []}
        />
      }
      meta={days && !hidden ? <HealthMeta days={days} ops={ops} /> : null}
      actions={menu}
    >
      {hidden ? (
        <HiddenHealth />
      ) : data && days ? (
        <HealthBody data={data} days={days} />
      ) : (
        <StateNotice kind="error" title="Unreadable response" />
      )}
    </Page>
  );
}

/** Production: the health:read session, read once. */
function LiveHealth({
  session: injected,
  fetch: fetcher,
  ops,
}: {
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
  ops?: OpsViewProps;
}) {
  const [health] = useState<PrivateReaderSession | null>(
    () =>
      injected ??
      (typeof window === "undefined" ? null : sharedHealthSession()),
  );
  const session = useDataSession({
    enabled: true,
    session: health ?? undefined,
    fetch: fetcher,
  });
  const hidden = useHidePrivate();
  const [read, setRead] = useState<Read>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const ready = session.status === "ready" && health !== null;
  useEffect(() => {
    if (!ready || !health) return;
    const controller = new AbortController();
    setRead({ status: "loading" });
    readHealthDaily(health, HEALTH_READ_DAYS, {
      fetch: fetcher,
      signal: controller.signal,
    }).then(
      (data) => {
        if (!controller.signal.aborted) setRead({ status: "ready", data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setRead({ status: "failed", title: failureTitle(error) });
      },
    );
    return () => controller.abort();
  }, [ready, health, fetcher, session.generation, attempt]);
  // Readings never outlive the session that read them.
  const shown = ready && read.status === "ready" ? read.data : null;
  const { days, menu } = useRange(shown);
  let body: React.ReactNode;
  if (!ready) body = <SessionNotice session={session} label="health" />;
  else if (hidden) body = <HiddenHealth />;
  else if (read.status === "loading")
    body = <LoadingSkeleton label="health" columns={4} />;
  else if (read.status === "failed")
    body = (
      <StateNotice
        kind="error"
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
  else body = days && <HealthBody data={read.data} days={days} />;
  return (
    <Page
      meta={days && !hidden ? <HealthMeta days={days} ops={ops} /> : null}
      actions={
        <>
          {ready && menu}
          <DataSessionControl session={session} />
        </>
      }
    >
      {body}
    </Page>
  );
}

export function HealthView({
  enabled,
  fixture,
  session,
  fetch: fetcher,
  ops,
}: {
  /** PRIVATE_READER_ENABLED and PRIVATE_READER_HEALTH_ENABLED are both
   * exactly "true" on the server. */
  enabled: boolean;
  /** Development only: System's reply shape, synthetic. */
  fixture?: unknown;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
  /** The ops reader's gate and fixtures, for health.ingest and
   * health.metrics. */
  ops?: OpsViewProps;
}) {
  if (fixture !== undefined)
    return <FixtureHealth fixture={fixture} ops={ops} />;
  // Off: nothing is read. What is true is the last phone sync and what the
  // metric check says; never a number.
  if (!enabled)
    return (
      <Page
        meta={
          <span className="health-meta">
            <CollectionFacts ops={ops} />
          </span>
        }
      >
        <StateNotice
          kind="empty"
          icon={HeartbeatIcon}
          title="Health is off"
          description="The phone's readings show once the health reader is on."
        />
      </Page>
    );
  return <LiveHealth session={session} fetch={fetcher} ops={ops} />;
}
