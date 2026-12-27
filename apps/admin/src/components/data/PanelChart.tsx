import React, { useMemo } from "react";
import {
  panelNoun,
  panelPoints,
  panelScale,
  panelValue,
  shiftDate,
  type PanelLevel,
  type PanelPoint,
} from "../../lib/panel-summary";
import type { PanelMetric } from "../../lib/private-reader-panel";
import {
  Chart,
  ChartSpark,
  type ChartKind,
  type ChartPoint,
  useCovered,
} from "../workspace/Workspace";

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

/** A day's total is a bar from zero. A level is a line on its own range. */
const kindOf = ({ kind }: PanelMetric): ChartKind =>
  kind === "total" ? "bars" : "line";

/** The low and high that belong to a level: the service's detail readings of
 * the same group and unit, once there are two of them. */
function rangeText(
  metrics: readonly PanelMetric[],
  metric: PanelMetric,
  { date, span }: PanelPoint,
): string | null {
  const bounds = metrics.filter(
    (each) =>
      each.detail &&
      each.kind === "level" &&
      each.group === metric.group &&
      each.unit === metric.unit,
  );
  if (metric.kind !== "level" || bounds.length < 2) return null;
  const values = Array.from({ length: span }, (_, day) =>
    bounds.flatMap(({ values }) => values.get(shiftDate(date, day)) ?? []),
  ).flat();
  if (values.length < 2) return null;
  return `${panelValue(metric, Math.min(...values))} to ${panelValue(metric, Math.max(...values))}`;
}

function plotOf(
  days: readonly string[],
  metric: PanelMetric,
  covered: boolean,
  /** The line drawn across the plot. A week's bar can sit under it. */
  average: number | null = null,
) {
  const points = panelPoints(days, metric);
  // Every covered reading is 1: halfway up, whatever the metric.
  if (covered && points.length)
    return { points, scale: { min: 0, max: 2, ticks: [0, 1, 2] } };
  const values = points.flatMap(({ value }) => (value === null ? [] : [value]));
  if (!values.length) return null;
  if (average !== null) values.push(average);
  return { points, scale: panelScale(values, metric.kind === "total") };
}

/** Today's total is still filling up. */
const toneOf = (metric: PanelMetric, today: string, point: PanelPoint) =>
  metric.kind === "total" && point.span === 1 && point.date === today
    ? ("part" as const)
    : undefined;

/** A week without a reading breaks the line. */
const reachOf = (points: readonly PanelPoint[]) =>
  7 / Math.max(1, points.at(-1)?.span ?? 1);

/** A row's trend: the marks alone. The row's cells hold the numbers. */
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
  if (!plot) return null;
  return (
    <ChartSpark
      kind={kindOf(metric)}
      covered={covered}
      scale={plot.scale}
      reach={reachOf(plot.points)}
      points={plot.points.map((point) => ({
        key: point.date,
        value: point.value,
        tone: toneOf(metric, days[0]!, point),
      }))}
    />
  );
}

/**
 * The chosen reading over the range: bars from zero with their average for a
 * day's total, a line on its own scale for a level, a gap where nothing
 * arrived. The table under it holds the same numbers.
 */
export function PanelChart({
  days,
  level,
  metrics,
  onOpen,
}: {
  days: readonly string[];
  level: PanelLevel;
  /** Every reading of the panel, for a level's low and high. */
  metrics: readonly PanelMetric[];
  onOpen: (date: string, trigger: HTMLElement) => void;
}) {
  const { metric } = level;
  const total = metric.kind === "total";
  const average = total ? level.average : null;
  const covered = useCovered();
  const plot = useMemo(
    () => plotOf(days, metric, covered, average),
    [days, metric, covered, average],
  );
  if (!plot)
    return (
      <p className="panel-chart-empty">
        No {panelNoun(metric)} arrived in these {days.length} days
      </p>
    );
  const byWeek = plot.points.at(-1)!.span > 1;
  const points = plot.points.map((point): ChartPoint => {
    const tone = toneOf(metric, days[0]!, point);
    const notes = [
      tone && "so far today",
      rangeText(metrics, metric, point),
      point.span > 1 && `${point.readings} of ${point.span} days`,
    ].filter(Boolean);
    return {
      key: point.date,
      name: pointDate(point),
      tick: shortDate(point.date),
      value: point.value,
      text:
        point.value === null
          ? "Nothing arrived"
          : `${panelValue(metric, point.value)}${point.span > 1 && total ? " a day" : ""}`,
      note: point.value === null ? null : notes.join(", ") || null,
      tone,
      opens: point.span === 1 && point.value !== null,
    };
  });
  const newest = days.find((date) => metric.values.has(date))!;
  return (
    <Chart
      label={`${metric.label} by ${byWeek ? "week" : "day"}`}
      kind={kindOf(metric)}
      points={points}
      scale={plot.scale}
      reach={reachOf(plot.points)}
      tickText={(tick) => tick.toLocaleString("en-US")}
      average={average}
      covered={covered}
      rest={
        average !== null
          ? {
              text: panelValue(metric, average),
              note: `Average day, last ${days.length} days`,
            }
          : {
              text: panelValue(metric, metric.values.get(newest)!),
              note: total ? "So far today" : `Latest, ${shortDate(newest)}`,
            }
      }
      items={
        average !== null
          ? [
              ["mark", byWeek ? "Week, as a daily average" : "Day"],
              ...(points.some(({ tone, value }) => tone && value !== null)
                ? [["part", "Today so far"] as const]
                : []),
              ["average", "Average"],
            ]
          : undefined
      }
      onOpen={(index, trigger) => onOpen(points[index]!.key, trigger)}
    />
  );
}
