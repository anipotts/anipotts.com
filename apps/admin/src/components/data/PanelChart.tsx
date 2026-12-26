import React, { useMemo, useState } from "react";
import {
  panelNoun,
  panelPoints,
  panelRuns,
  panelScale,
  panelValue,
  shiftDate,
  type PanelPoint,
} from "../../lib/panel-summary";
import { Private, useCovered } from "../workspace/Workspace";
import type { PanelMetric } from "../../lib/private-reader-panel";

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const WEEKDAY = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
/** "Dec 20". */
export const shortDate = (date: string) => DAY.format(Date.parse(date));

const pointDate = (point: PanelPoint) =>
  point.span === 1
    ? WEEKDAY.format(Date.parse(point.date))
    : `${shortDate(point.date)} to ${shortDate(shiftDate(point.date, point.span - 1))}`;

/** The value a point holds, said whole: a week's is a daily average over the
 * days that have one. */
const pointValue = (metric: PanelMetric, point: PanelPoint) =>
  point.value === null
    ? "Nothing arrived"
    : `${panelValue(metric, point.value)}${point.span > 1 && metric.kind === "total" ? " a day" : ""}`;

type Plot = {
  points: PanelPoint[];
  min: number;
  max: number;
  ticks: number[];
};

function plotOf(
  days: readonly string[],
  metric: PanelMetric,
  covered: boolean,
): Plot | null {
  const points = panelPoints(days, metric);
  // Every covered reading is 1: halfway up, whatever the metric.
  if (covered && points.length)
    return { points, min: 0, max: 2, ticks: [0, 1, 2] };
  const values = points.flatMap(({ value }) => (value === null ? [] : [value]));
  if (!values.length) return null;
  return { points, ...panelScale(values, metric.kind === "total") };
}

const share = (value: number, { min, max }: Plot) =>
  ((value - min) / (max - min)) * 100;
/** A point's centre across the plot, in percent. */
const across = (index: number, count: number) => ((index + 0.5) / count) * 100;

/** The marks, in percent of the plot, so they need no measuring and the
 * server draws what the browser keeps. */
function Marks({
  plot,
  metric,
  active,
}: {
  plot: Plot;
  metric: PanelMetric;
  active?: number | null;
}) {
  const count = plot.points.length;
  if (metric.kind === "total")
    return plot.points.map(({ date, value }, index) =>
      value === null ? null : (
        <span
          key={date}
          className="panel-bar"
          data-active={index === active || undefined}
          style={{
            insetInlineStart: `${(index / count) * 100}%`,
            inlineSize: `${100 / count}%`,
            blockSize: `${share(value, plot)}%`,
          }}
        />
      ),
    );
  const runs = panelRuns(plot.points);
  return (
    <>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {runs
          .filter((run) => run.length > 1)
          .map((run) => (
            <polyline
              key={run[0]!.index}
              points={run
                .map(
                  ({ index, value }) =>
                    `${across(index, count).toFixed(3)},${(100 - share(value, plot)).toFixed(3)}`,
                )
                .join(" ")}
            />
          ))}
      </svg>
      {runs.flatMap((run) =>
        run
          .filter(({ index }) => run.length === 1 || index === active)
          .map(({ index, value }) => (
            <span
              key={index}
              className="panel-dot"
              data-active={index === active || undefined}
              style={{
                insetInlineStart: `${across(index, count)}%`,
                insetBlockEnd: `${share(value, plot)}%`,
              }}
            />
          )),
      )}
    </>
  );
}

/** A tile's trend: the marks alone. The chart beside it holds the numbers. */
export function PanelSpark({
  days,
  metric,
}: {
  days: readonly string[];
  metric: PanelMetric;
}) {
  const covered = useCovered();
  const plot = useMemo(
    () => plotOf(days, metric, covered),
    [days, metric, covered],
  );
  return (
    <span
      className="panel-spark"
      data-covered={covered || undefined}
      aria-hidden="true"
    >
      {plot && <Marks plot={plot} metric={metric} />}
    </span>
  );
}

/** At most this many dates under the plot. */
const DATE_LABELS = 5;

/**
 * One reading over the range: bars from zero for a day's total, a line on its
 * own scale for a level, a gap where nothing arrived. Pointing at a day, or
 * the arrow keys, read it out; a click or Enter opens it. The table under it
 * holds the same numbers.
 */
export function PanelChart({
  days,
  metric,
  onOpen,
}: {
  days: readonly string[];
  metric: PanelMetric;
  onOpen: (date: string, trigger: HTMLElement) => void;
}) {
  const covered = useCovered();
  const plot = useMemo(
    () => plotOf(days, metric, covered),
    [days, metric, covered],
  );
  const [picked, setPicked] = useState<number | null>(null);
  if (!plot)
    return (
      <p className="panel-chart-empty">
        No {panelNoun(metric)} arrived in these {days.length} days
      </p>
    );
  const { points, ticks } = plot;
  const count = points.length;
  const active = picked !== null && picked < count ? picked : null;
  const point = active === null ? null : points[active]!;
  const at = active === null ? 0 : across(active, count);
  const newest = points.at(-1)!;
  const said = point ?? newest;
  const every = Math.max(1, Math.ceil(count / DATE_LABELS));
  const open = (index: number, trigger: HTMLElement) => {
    const { date, span, value } = points[index]!;
    if (span === 1 && value !== null) onOpen(date, trigger);
  };
  const indexAt = (event: React.MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (event.clientX - box.left) / (box.width || 1);
    return Math.min(count - 1, Math.max(0, Math.floor(along * count)));
  };
  return (
    <div className="panel-chart" data-covered={covered || undefined}>
      <div className="panel-chart-scale" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} style={{ insetBlockEnd: `${share(tick, plot)}%` }}>
            <Private>{tick.toLocaleString("en-US")}</Private>
          </span>
        ))}
      </div>
      <div
        className="panel-chart-plot"
        data-opens={point?.span === 1 && point.value !== null ? "" : undefined}
        role="slider"
        tabIndex={0}
        aria-label={`${metric.label} by ${newest.span === 1 ? "day" : "week"}`}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={(active ?? count - 1) + 1}
        aria-valuetext={`${pointDate(said)}, ${covered ? "hidden" : pointValue(metric, said)}`}
        onPointerMove={(event) => setPicked(indexAt(event))}
        onPointerDown={(event) => setPicked(indexAt(event))}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setPicked(null);
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible"))
            setPicked((now) => now ?? count - 1);
        }}
        onBlur={() => setPicked(null)}
        onClick={(event) => {
          // A finger reads the day first; the table opens it.
          if ((event.nativeEvent as PointerEvent).pointerType !== "touch")
            open(indexAt(event), event.currentTarget);
        }}
        onKeyDown={(event) => {
          const from = active ?? count - 1;
          const to = {
            ArrowLeft: from - 1,
            ArrowRight: from + 1,
            Home: 0,
            End: count - 1,
          }[event.key];
          if (event.key === "Enter") open(from, event.currentTarget);
          else if (to !== undefined)
            setPicked(Math.min(count - 1, Math.max(0, to)));
          else return;
          event.preventDefault();
        }}
      >
        {ticks.map((tick) => (
          <span
            key={tick}
            className="panel-chart-line"
            style={{ insetBlockEnd: `${share(tick, plot)}%` }}
          />
        ))}
        {active !== null && (
          <span
            className="panel-chart-band"
            style={{
              insetInlineStart: `${(active / count) * 100}%`,
              inlineSize: `${100 / count}%`,
            }}
          />
        )}
        <Marks plot={plot} metric={metric} active={active} />
        {point && (
          <span
            className="panel-chart-tip"
            aria-hidden="true"
            style={{
              insetInlineStart: `${at}%`,
              // Slides with the point, so it never leaves the plot.
              transform: `translateX(-${at}%)`,
            }}
          >
            <strong>
              <Private>{pointValue(metric, point)}</Private>
            </strong>
            <span>{pointDate(point)}</span>
            {point.span > 1 && !covered && (
              <span>
                {point.readings} of {point.span} days
              </span>
            )}
          </span>
        )}
      </div>
      <div className="panel-chart-dates" aria-hidden="true">
        {points.map((each, index) =>
          (count - 1 - index) % every === 0 ? (
            <span
              key={each.date}
              data-edge={
                index === count - 1 ? "end" : index === 0 ? "start" : undefined
              }
              style={{ insetInlineStart: `${across(index, count)}%` }}
            >
              {shortDate(each.date)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}
