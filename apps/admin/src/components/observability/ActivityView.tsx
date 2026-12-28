import React, { useMemo, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import {
  ToggleButton,
  ToggleButtonGroup,
} from "@astryxdesign/core/ToggleButton";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import {
  BroadcastIcon,
  ListBulletsIcon,
  PipeIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  humanize,
  opsActivitySource,
  opsRouteLabel,
  type OpsEvent,
} from "../../lib/ops-events";
import {
  opsActivityRows,
  opsPlainDetail,
  opsPlumbingCount,
  type OpsActivityRow,
} from "../../lib/ops-view";
import {
  opsDayCounts,
  opsDigest,
  opsReadFine,
  opsRoutine,
  opsStories,
  opsStoriesOn,
  OPS_STRIP_DAYS,
  type OpsDayCount,
  type OpsStory,
} from "../../lib/ops-insights";
import { opsMark } from "../../lib/marks";
import { deviceName } from "../../lib/naming";
import { panelScale } from "../../lib/panel-summary";
import {
  CELL_WIDTHS,
  ChartKey,
  DataTable,
  DayLabel,
  DetailText,
  Duration,
  FilterBar,
  FilterMenu,
  LOADING_PAGE_ROWS,
  Loading,
  RelativeTime,
  StickyBar,
  RowTitle,
  StateBadge,
  StateNotice,
  StateTransition,
  Withheld,
  WorkspaceSection,
  type Column,
} from "../workspace/Workspace";
import {
  DeviceTile,
  EntryTile,
  HourTime,
  HttpStatus,
  RunResult,
  entryKeep,
  entryKind,
  entryNaming,
  routeMark,
} from "./cells";
import {
  OpsPage,
  catalogOf,
  opsEventsGap,
  type OpsCatalog,
  type OpsData,
} from "./frame";
import { opsEntryHref } from "./StatusView";
import { BrandTile } from "../BrandTile";
import { clockText, dayKey, durationText, hourText } from "../workspace/format";
import { badgeFor } from "../workspace/state";
import { shortDay } from "./HealthStrip";

/** Rows per step of Activity; "Show more" adds another step. */
const ACTIVITY_STEP = 100;

/** What Activity shows. Highlights is the default: what changed and what
 * failed, each entry's changes on one day told once. */
type Mode = "highlights" | "problems" | "all";
const MODES: readonly (readonly [Mode, string])[] = [
  ["highlights", "Highlights"],
  ["problems", "Problems"],
  ["all", "Everything"],
];

type Row = OpsActivityRow & { story?: OpsStory };

/** The entry an event is about, when the catalog holds it. */
function entryOf(event: OpsEvent, catalog: OpsCatalog) {
  return event.kind === "access" ? undefined : catalog.get(event.subject);
}

/** The newest events a row lists. A job that failed all day has a hundred, and
 * they all say the same. */
const BURST_SHOWN = 10;

function isProblem(event: OpsEvent) {
  switch (event.kind) {
    case "access":
      return !opsReadFine(event.status);
    case "run":
      return event.exit !== null && event.exit !== 0;
    case "transition":
      return ["failing", "degraded", "stale"].includes(event.to);
    default:
      return false;
  }
}

function eventOutcome(event: OpsEvent) {
  switch (event.kind) {
    case "access":
      return event.status >= 400
        ? `HTTP error ${event.status}`
        : `HTTP ${event.status}`;
    case "run":
      return event.exit === null
        ? "Exit status unavailable"
        : event.exit === 0
          ? "Run succeeded"
          : `Run failed with exit ${event.exit}`;
    case "transition":
      return event.from
        ? `${humanize(event.from)} to ${humanize(event.to)}`
        : humanize(event.to);
    default:
      return humanize(event.rawKind);
  }
}

/** The median of a burst's latencies. */
function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/** A burst's worst result: the highest HTTP status, or a non-zero exit. */
function worstStatus(row: Row) {
  return Math.max(
    ...row.events.map((event) => (event.kind === "access" ? event.status : 0)),
  );
}
function worstExit(row: Row) {
  const exits = row.events.map((event) =>
    event.kind === "run" ? event.exit : null,
  );
  return (
    exits.find((exit) => exit !== null && exit !== 0) ??
    (exits.some((exit) => exit === 0) ? 0 : null)
  );
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** A burst's size as "×3", said in full for assistive technology and the
 * tooltip, so it never crowds the chips beside it. */
function Burst({ count, noun }: { count: number; noun: [string, string] }) {
  const said = plural(count, noun[0], noun[1]);
  return (
    <span className="ops-burst workspace-figure" title={said}>
      <span aria-hidden="true">×{count}</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}

/** How long it took, inside the Change cell, where the Took column has
 * dropped (medium); CSS shows it only there. */
function TookInline({ row }: { row: Row }) {
  return (
    <span className="ops-change-took" aria-hidden="true">
      <Took row={row} />
    </span>
  );
}

/** A moment as a row under `day` says it: the clock, with the date when it
 * was another day. */
function moment(at: string, day: string, now?: number) {
  const ms = Date.parse(at);
  return dayKey(at) === day ? hourText(ms) : clockText(ms, now);
}

/** A problem in one line: how it ended, or since when it has been broken. */
function storyText(row: Row & { story: OpsStory }, now?: number) {
  const { story, day } = row;
  const times = story.times > 1 ? ` ${story.times} times` : "";
  if (story.open) {
    const since = story.since
      ? `since ${moment(story.since, day, now)}`
      : "since before these events";
    const reason = story.reason ? opsPlainDetail(story.reason) : null;
    const broke = times ? `, broke${times} that day` : "";
    return reason
      ? `${reason}, ${since}${broke}`
      : `${since[0]!.toUpperCase()}${since.slice(1)}${broke}`;
  }
  const label = badgeFor("ops", story.worst).label;
  const held = durationText(story.ms);
  const was = `${label}${times}${held ? ` for ${held}${times ? " in all" : ""}` : ""}`;
  return story.state === "ok" && story.until
    ? `${was}, working again since ${moment(story.until, day, now)}`
    : `${was}, then ${badgeFor("ops", story.state).label.toLowerCase()}`;
}

/** One problem and its fix: the state it is in now, then what happened. */
function Story({ row, now }: { row: Row & { story: OpsStory }; now?: number }) {
  const { story } = row;
  return (
    <HStack as="span" className="ops-change">
      {story.state === "ok" ? (
        // Only an exception gets a chip, so a fixed problem reads quietly.
        <span className="workspace-transition-word">Fixed</span>
      ) : (
        <StateBadge domain="ops" state={story.state} />
      )}
      <DetailText lines={1}>{storyText(row, now)}</DetailText>
    </HStack>
  );
}

const hasStory = (row: Row): row is Row & { story: OpsStory } =>
  row.story !== undefined;

/** What changed: the two states of a transition (a burst of one pair, or a
 * burst that came back, through the worst state it reached), a run's
 * result, a read's status code, each with the burst's count. A detail that
 * has no room left is dropped rather than shown as a sliver
 * (observability-workspace.css). */
function Change({
  row,
  catalog,
  now,
}: {
  row: Row;
  catalog: OpsCatalog;
  now?: number;
}) {
  if (hasStory(row)) return <Story row={row} now={now} />;
  const { latest, earliest } = row;
  if (latest.kind === "transition" && earliest.kind === "transition")
    return (
      <span className="ops-change">
        <StateTransition
          domain="ops"
          from={earliest.from}
          via={row.via}
          to={latest.to}
        />
        {row.via
          ? row.flaps > 1 && (
              <Burst count={row.flaps} noun={["round trip", "round trips"]} />
            )
          : row.count > 1 && (
              <Burst count={row.count} noun={["change", "changes"]} />
            )}
        {latest.detail && (
          <DetailText lines={1}>{opsPlainDetail(latest.detail)}</DetailText>
        )}
      </span>
    );
  if (latest.kind === "run")
    return (
      <span className="ops-change">
        <RunResult
          exit={worstExit(row)}
          trigger={entryOf(latest, catalog)?.trigger}
        />
        {row.runs > 1 && <Burst count={row.runs} noun={["run", "runs"]} />}
        <TookInline row={row} />
      </span>
    );
  if (latest.kind === "access")
    return (
      <span className="ops-change">
        <HttpStatus status={worstStatus(row)} />
        {row.count > 1 && <Burst count={row.count} noun={["read", "reads"]} />}
        <TookInline row={row} />
      </span>
    );
  return latest.detail ? (
    <DetailText lines={1}>{opsPlainDetail(latest.detail)}</DetailText>
  ) : null;
}

/** How long it took: a read's latency (a burst's median) or a run's
 * duration. */
function Took({ row }: { row: Row }) {
  const { latest } = row;
  if (hasStory(row)) return null;
  if (latest.kind === "access") {
    const values = row.events.flatMap((event) =>
      event.kind === "access" ? [event.ms] : [],
    );
    const low = Math.min(...values);
    const high = Math.max(...values);
    return (
      <span
        title={
          values.length > 1
            ? `Median of ${values.length}, ${low}ms to ${high}ms`
            : undefined
        }
      >
        <Duration ms={median(values)} />
      </span>
    );
  }
  if (latest.kind === "run") return <Duration ms={latest.ms} />;
  return null;
}

/** The device: the one that read, or the host the entry runs on. */
function deviceOf(event: OpsEvent, catalog: OpsCatalog) {
  if (event.kind === "access") return event.device;
  const entry = catalog.get(event.subject);
  if (!entry || entry.kind === "host") return null;
  const naming = entryNaming(entry);
  return naming.device ? entry.host : null;
}

function When({ row, now }: { row: Row; now?: number }) {
  return (
    <span
      title={
        row.count > 1
          ? `${row.count} events from ${hourText(Date.parse(row.earliest.at))} to ${hourText(Date.parse(row.latest.at))}`
          : undefined
      }
    >
      <HourTime at={row.latest.at} now={now} />
    </span>
  );
}

function activityColumns(
  catalog: OpsCatalog,
  now?: number,
  names?: ReadonlyMap<string, string>,
): Column<Row>[] {
  return [
    {
      key: "event",
      priority: 0,
      header: "Event",
      render: (row) => {
        const { latest } = row;
        const entry = entryOf(latest, catalog);
        const device = deviceOf(latest, catalog);
        // A phone row's second line says only what adds information: a
        // change of state, a failed run or read, or a burst's count.
        const informative =
          hasStory(row) ||
          latest.kind === "transition" ||
          latest.kind === "other" ||
          row.count > 1 ||
          row.runs > 1 ||
          (latest.kind === "run" &&
            worstExit(row) !== 0 &&
            worstExit(row) !== null) ||
          (latest.kind === "access" && worstStatus(row) >= 300);
        const common = {
          tooltip:
            latest.kind === "access"
              ? `${latest.subject}${latest.device ? `\n${deviceName(latest.device)}` : ""}`
              : latest.subject,
          mobile: informative ? (
            <Change row={row} catalog={catalog} now={now} />
          ) : undefined,
          secondary:
            row.count > 1 ? (
              <details className="ops-event-burst">
                <summary aria-label={`Show each of ${row.count} events`}>
                  Show each
                </summary>
                <ul>
                  {row.events.slice(0, BURST_SHOWN).map((event) => (
                    <li key={event.seq}>
                      <RelativeTime value={event.at} format="time" />{" "}
                      {eventOutcome(event)}
                    </li>
                  ))}
                  {row.count > BURST_SHOWN && (
                    <li>and {row.count - BURST_SHOWN} earlier</li>
                  )}
                </ul>
              </details>
            ) : undefined,
          end: (
            <>
              {device && <DeviceTile device={device} />}
              <HourTime at={latest.at} now={now} />
            </>
          ),
        };
        if (latest.kind === "access") {
          const route = routeMark(latest.subject);
          return (
            <RowTitle
              {...common}
              icon={route.icon}
              mark={route.mark ? <BrandTile id={route.mark} /> : undefined}
              kind="Reader access"
              title={opsRouteLabel(latest.subject)}
            />
          );
        }
        const naming = entryNaming(
          entry ?? { id: latest.subject, name: latest.subject },
          names,
        );
        return (
          <RowTitle
            {...common}
            mark={
              entry ? (
                <EntryTile naming={naming} />
              ) : (
                <BrandTile {...tileOf(latest.subject)} />
              )
            }
            kind={
              latest.kind === "other"
                ? humanize(latest.rawKind)
                : latest.kind === "run"
                  ? `Run, ${entry ? entryKind(entry, naming) : "not in the catalog"}`
                  : `Change, ${entry ? entryKind(entry, naming) : "not in the catalog"}`
            }
            title={entry ? naming.name : latest.subject}
            // A name two Macs share carries its host in words, beside the
            // device tile too, which alone is too small to tell them apart.
            keep={entry ? entryKeep(entry, names) : undefined}
            href={entry ? opsEntryHref(entry.id) : undefined}
          />
        );
      },
    },
    {
      key: "change",
      // On a phone it is line 2, so the time keeps its place.
      priority: 2,
      header: "Change",
      share: 0.5,
      // A change of state through its worst state is three chips (230px);
      // they stay whole and the name gives way, keeping its host.
      min: 256,
      render: (row) => <Change row={row} catalog={catalog} now={now} />,
    },
    {
      key: "took",
      priority: 1,
      header: "Took",
      width: CELL_WIDTHS.figure,
      numeric: true,
      hideBelow: "large",
      render: (row) => <Took row={row} />,
    },
    {
      key: "device",
      priority: 1,
      header: <span className="sr-only">Device</span>,
      width: CELL_WIDTHS.tile,
      // Below large the tile rides in the When cell, so Event and Change
      // keep the width: a name whole and a change's chips whole.
      hideBelow: "large",
      render: ({ latest }) => {
        const device = deviceOf(latest, catalog);
        return device ? (
          <DeviceTile device={device} />
        ) : (
          <span className="sr-only">No device</span>
        );
      },
    },
    {
      key: "at",
      priority: 1,
      header: "When",
      width: CELL_WIDTHS.time,
      render: (row) => {
        const device = deviceOf(row.latest, catalog);
        return (
          <span className="ops-when">
            {device && (
              <span className="ops-when-device">
                <DeviceTile device={device} />
              </span>
            )}
            <When row={row} now={now} />
          </span>
        );
      },
    },
  ];
}

function tileOf(subject: string) {
  const tile = opsMark({ id: subject });
  return { id: tile.id, kind: tile.kind };
}

function MenuCount({ value }: { value: number }) {
  return <span className="ops-menu-count workspace-figure">{value}</span>;
}

/** The one chip that shows plumbing: preflights, the reader's probe and
 * admin's own polling, left out by default. */
function PlumbingChip({
  count,
  shown,
  onToggle,
}: {
  count: number;
  shown: boolean;
  onToggle: () => void;
}) {
  const name = "Preflights, probes and admin polling";
  return (
    <button
      type="button"
      className="ops-chip-toggle"
      aria-pressed={shown}
      title={
        shown ? `Hide ${name.toLowerCase()}` : `Show ${name.toLowerCase()}`
      }
      onClick={onToggle}
    >
      {/* On phones the pipe stands for the word, so the chip and the source
          menu fit beside the clock's line. */}
      <PipeIcon
        weight="regular"
        aria-hidden="true"
        className="ops-chip-glyph"
      />
      <span className="ops-chip-label">Polling</span>
      <span className="workspace-figure ops-chip-count">{count}</span>
    </button>
  );
}

/** The scale beside the bars, with its lines behind them. */
function DayScale({ ticks }: { ticks: readonly number[] }) {
  const most = ticks.at(-1)!;
  return (
    <VStack as="span" className="ops-days-scale" aria-hidden="true">
      {ticks.map((tick) => (
        <span key={tick} style={{ insetBlockEnd: `${(tick / most) * 100}%` }}>
          {tick.toLocaleString("en-US")}
        </span>
      ))}
    </VStack>
  );
}

/**
 * Events per day: changes and runs, the ones that were problems in red on
 * top. A day is a filter, so the list below follows the bar that was
 * pressed. The numbers are in each bar's name.
 */
function DayChart({
  days,
  selected,
  onSelect,
}: {
  days: readonly OpsDayCount[];
  selected: string | null;
  onSelect: (day: string | null) => void;
}) {
  const events = (day: OpsDayCount) => day.changes + day.runs;
  const { ticks } = panelScale(
    [Math.max(3, ...days.map((day) => events(day)))],
    true,
  );
  const most = ticks.at(-1)!;
  const shown = days.filter((day) => !selected || day.day === selected);
  const sum = (of: (day: OpsDayCount) => number) =>
    shown.reduce((total, day) => total + of(day), 0);
  return (
    <WorkspaceSection
      title="Events per day"
      meta={`${plural(sum(events), "change or run", "changes and runs")}, ${plural(
        sum((day) => day.problems),
        "problem",
        "problems",
      )}, ${selected ? shortDay(selected) : `last ${days.length} days`}`}
    >
      <HStack gap={3} className="ops-days">
        <DayScale ticks={ticks} />
        <HStack gap={0.5} role="group" aria-label="Events per day">
          {days.map((day, index) => {
            const text = !day.recorded
              ? `${shortDay(day.day)}: not recorded`
              : `${shortDay(day.day)}: ${plural(day.problems, "problem", "problems")}, ${plural(day.changes, "change", "changes")}, ${plural(day.runs, "run", "runs")}`;
            return (
              <button
                key={day.day}
                type="button"
                className="ops-day"
                disabled={!day.recorded}
                aria-pressed={selected === day.day}
                aria-label={text}
                title={text}
                onClick={() => onSelect(selected === day.day ? null : day.day)}
              >
                <VStack
                  as="span"
                  hAlign="center"
                  vAlign="end"
                  className="ops-day-plot"
                  aria-hidden="true"
                >
                  {day.recorded && (
                    <span
                      className="ops-day-bar"
                      data-empty={events(day) === 0 || undefined}
                      style={{ blockSize: `${(events(day) / most) * 100}%` }}
                    >
                      {day.problems > 0 && (
                        <span
                          className="ops-day-problems"
                          style={{
                            blockSize: `${(day.problems / events(day)) * 100}%`,
                          }}
                        />
                      )}
                    </span>
                  )}
                </VStack>
                <span
                  className="ops-day-label"
                  aria-hidden="true"
                  data-minor={(days.length - 1 - index) % 2 === 1 || undefined}
                  data-major={(days.length - 1 - index) % 4 === 0 || undefined}
                >
                  {index === days.length - 1 ? "Today" : shortDay(day.day)}
                </span>
              </button>
            );
          })}
        </HStack>
      </HStack>
      <ChartKey
        items={[
          ["mark", "Changes and runs"],
          ["bad", "Problems"],
        ]}
      />
    </WorkspaceSection>
  );
}

/** The chart before its days are known: the dates' places on one baseline. */
function DayChartLoading() {
  return (
    <WorkspaceSection
      title="Events per day"
      meta={`Last ${OPS_STRIP_DAYS} days`}
    >
      <Loading>
        <HStack gap={3} className="ops-days">
          <span className="ops-days-scale" />
          <HStack gap={0.5}>
            {Array.from({ length: OPS_STRIP_DAYS }, (_, day) => (
              <span key={day} className="ops-day">
                <VStack
                  as="span"
                  hAlign="center"
                  vAlign="end"
                  className="ops-day-plot"
                >
                  <span className="ops-day-bar" data-empty="" />
                </VStack>
                <span
                  className="ops-day-label"
                  data-minor={(OPS_STRIP_DAYS - 1 - day) % 2 === 1 || undefined}
                  data-major={(OPS_STRIP_DAYS - 1 - day) % 4 === 0 || undefined}
                >
                  <Withheld />
                </span>
              </span>
            ))}
          </HStack>
        </HStack>
      </Loading>
    </WorkspaceSection>
  );
}

export function ActivityView({
  data,
  loading = false,
}: {
  data: OpsData;
  /** No event has been read yet. */
  loading?: boolean;
}) {
  const [source, setSource] = useState("all");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("highlights");
  const [plumbing, setPlumbing] = useState(false);
  const [limit, setLimit] = useState(ACTIVITY_STEP);
  const catalog = useMemo(() => catalogOf(data.snapshot), [data.snapshot]);
  const events = data.events?.recent;
  const hidden = useMemo(() => opsPlumbingCount(events ?? []), [events]);
  const today = dayKey(data.fixedNow ?? Date.now());
  const days = useMemo(
    () => opsDayCounts(events ?? [], data.fixedNow ?? Date.now()),
    // The day decides the chart, not a fixture's ticking clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, today],
  );
  const stories = useMemo(() => opsStories(events ?? []), [events]);
  const rows = useMemo<Row[]>(() => {
    const term = query.trim().toLowerCase();
    const matches = (event: OpsEvent) =>
      (!picked || dayKey(event.at) === picked) &&
      (!term ||
        [
          event.subject,
          entryOf(event, catalog)?.name,
          eventOutcome(event),
          "detail" in event && event.detail
            ? opsPlainDetail(event.detail)
            : null,
        ].some((value) => value?.toLowerCase().includes(term)));
    if (mode === "all")
      return opsActivityRows((events ?? []).filter(matches), { plumbing });
    // A problem and its fix are one row, so only what no problem holds is
    // still listed on its own.
    const rest = opsDigest(
      opsActivityRows(
        (events ?? []).filter(
          (event) =>
            !stories.used.has(event.seq) &&
            matches(event) &&
            (mode === "problems" ? isProblem(event) : !opsRoutine(event)),
        ),
      ),
    );
    const told = (
      picked ? opsStoriesOn(stories.rows, picked) : stories.rows
    ).filter((row) => row.events.some(matches));
    return [...told, ...rest].sort(
      (a, b) => Date.parse(b.latest.at) - Date.parse(a.latest.at),
    );
  }, [events, stories, plumbing, picked, mode, query, catalog]);
  const sourceOf = useMemo(() => {
    const cache = new Map<Row, { id: string; label: string }>();
    return (row: Row) => {
      let value = cache.get(row);
      if (!value) {
        // A failed run inside a problem doesn't move it to another source.
        const event = hasStory(row)
          ? row.events.find(({ kind }) => kind === "transition")
          : row.latest;
        value = opsActivitySource(event ?? row.latest, catalog);
        cache.set(row, value);
      }
      return value;
    };
  }, [catalog]);
  // Each source once, with its count, in name order.
  const sources = useMemo(() => {
    const seen = new Map<string, { label: string; count: number }>();
    for (const row of rows) {
      const { id, label } = sourceOf(row);
      const entry = seen.get(id) ?? { label, count: 0 };
      entry.count += 1;
      seen.set(id, entry);
    }
    return [...seen].sort((a, b) => a[1].label.localeCompare(b[1].label));
  }, [rows, sourceOf]);
  const columns = useMemo(
    () => activityColumns(catalog, data.fixedNow, data.names),
    [catalog, data.fixedNow, data.names],
  );
  const shown =
    source === "all" ? rows : rows.filter((row) => sourceOf(row).id === source);
  const visible = shown.slice(0, limit);
  const filtered = Boolean(query || picked || source !== "all");
  const choose = (next: string) => {
    setSource(next);
    setLimit(ACTIVITY_STEP);
  };
  const reset = () => {
    choose("all");
    setQuery("");
    setPicked(null);
  };
  return (
    <OpsPage
      data={data}
      view="activity"
      count={opsEventsGap(data) ? undefined : shown.length}
      loading={loading}
      retained={!loading}
      actions={
        <>
          {mode === "all" && hidden > 0 && (
            <PlumbingChip
              count={hidden}
              shown={plumbing}
              onToggle={() => {
                setPlumbing((value) => !value);
                setLimit(ACTIVITY_STEP);
              }}
            />
          )}
        </>
      }
    >
      {loading && <DayChartLoading />}
      {!loading && !opsEventsGap(data) && (events?.length ?? 0) > 0 && (
        <DayChart
          days={days}
          selected={picked}
          onSelect={(day) => {
            setPicked(day);
            setLimit(ACTIVITY_STEP);
          }}
        />
      )}
      <StickyBar>
        <FilterBar
          search={{
            label: "Search activity",
            value: query,
            onChange: (value) => {
              setQuery(value);
              setLimit(ACTIVITY_STEP);
            },
          }}
        >
          <ToggleButtonGroup
            label="Show"
            size="sm"
            value={mode}
            onChange={(next) => {
              // One is always on; pressing it again keeps it.
              if (!next) return;
              setMode(next as Mode);
              choose("all");
            }}
          >
            {MODES.map(([value, label]) => (
              <ToggleButton key={value} value={value} label={label} />
            ))}
          </ToggleButtonGroup>
          <FilterMenu
            label="Source"
            icon={BroadcastIcon}
            value={
              source === "all"
                ? "All"
                : (sources.find(([id]) => id === source)?.[1].label ?? "Source")
            }
            isActive={source !== "all"}
          >
            <DropdownMenuRadioGroup
              label="Event source"
              value={source}
              onChange={choose}
            >
              <DropdownMenuRadioItem
                value="all"
                label="All sources"
                endContent={<MenuCount value={rows.length} />}
              />
              {sources.map(([id, { label, count }]) => (
                <DropdownMenuRadioItem
                  key={id}
                  value={id}
                  label={label}
                  endContent={<MenuCount value={count} />}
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
              onClick={reset}
            />
          )}
        </FilterBar>
      </StickyBar>
      {loading || visible.length ? (
        <VStack gap={4}>
          <DataTable
            tableId="ops-activity"
            loading={loading}
            loadingRows={LOADING_PAGE_ROWS}
            loadingLines="phone"
            phoneDetails
            searchActive={filtered}
            rows={loading ? [] : visible}
            columns={columns}
            rowKey="key"
            label="Activity, newest first"
            noun={["event", "events"]}
            groupBy={(row) => row.day}
            groupLabel={(key) => <DayLabel day={key} now={data.fixedNow} />}
          />
          {shown.length > visible.length && (
            <Button
              label="Show more"
              size="sm"
              variant="secondary"
              onClick={() => setLimit((value) => value + ACTIVITY_STEP)}
            />
          )}
        </VStack>
      ) : !opsEventsGap(data) ? (
        <StateNotice
          kind="empty"
          icon={ListBulletsIcon}
          title={
            filtered
              ? "No matching events"
              : mode === "all"
                ? "No events yet"
                : "Nothing changed and nothing failed"
          }
          action={
            filtered ? (
              <Button
                type="button"
                label="Reset filters"
                size="sm"
                onClick={reset}
              />
            ) : undefined
          }
        />
      ) : null}
    </OpsPage>
  );
}
