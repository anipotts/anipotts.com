import type { Panel, PanelMetric, Reading } from "./private-reader-panel";

/**
 * What a panel page says about the days a service has: each metric's level over
 * a range beside the range before it, and the points its chart draws. Pure and
 * in memory; a missing day is always missing, never a zero, and nothing here
 * judges a value as good or bad or knows what is being measured.
 */

const FORMATS = [0, 1, 2, 3].map(
  (digits) =>
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }),
);

/** "8,412", "3.2". */
export const panelFigure = (metric: PanelMetric, value: number) =>
  FORMATS[metric.digits]!.format(value);

/** "8,412", "3.2 mi", "97%". */
export function panelValue(metric: PanelMetric, value: number): string {
  const figure = panelFigure(metric, value);
  if (!metric.unit) return figure;
  return metric.unit === "%" ? `${figure}%` : `${figure} ${metric.unit}`;
}

const DAY_MS = 86_400_000;
const dateMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** The calendar date `by` days from `date`. */
export const shiftDate = (date: string, by: number) =>
  new Date(dateMs(date) + by * DAY_MS).toISOString().slice(0, 10);

/** The metric's name inside a sentence. An initialism keeps its capitals. */
export const panelNoun = ({ label }: PanelMetric) =>
  /^[A-Z][a-z]/.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label;

/** The last `days` calendar days, newest first, ending on the service's own
 * day. `before` steps back that many whole ranges. */
export function rangeDays(today: string, days: number, before = 0): string[] {
  return Array.from({ length: days }, (_, index) =>
    shiftDate(today, -before * days - index),
  );
}

/** Whether a day holds any reading at all. */
export const hasReading = ({ metrics }: Panel, date: string) =>
  metrics.some(({ values }) => values.has(date));

const readingsOf = (days: readonly string[], metric: PanelMetric): Reading[] =>
  days.flatMap((date) => {
    const value = metric.values.get(date);
    return value === undefined ? [] : [{ date, value }];
  });

const mean = (values: ReadonlyArray<{ value: number }>) =>
  values.reduce((sum, { value }) => sum + value, 0) / values.length;

/** The fewest days either side needs before two ranges are compared. */
const COMPARE_DAYS = 4;

export type PanelLevel = {
  metric: PanelMetric;
  /** Days of the range with a reading. */
  days: number;
  /** The mean of the days that have a reading; null when none does. */
  average: number | null;
  high: Reading | null;
  low: Reading | null;
  /** Change of the average from the range before, as a fraction. Null when
   * today is all there is, or either range has too few days. */
  change: number | null;
};

/** One reading over a range. Today is still filling up, so its totals count
 * for the chart and the table but not for an average, a low or a change. */
export function panelLevel(
  today: string,
  metric: PanelMetric,
  days: number,
): PanelLevel {
  const range = rangeDays(today, days);
  const all = readingsOf(range, metric);
  const settled =
    metric.kind === "total" ? readingsOf(range.slice(1), metric) : all;
  const past = readingsOf(rangeDays(today, days, 1), metric);
  const average = settled.length ? mean(settled) : null;
  const pick = (from: typeof all, better: (a: number, b: number) => boolean) =>
    from.reduce<(typeof all)[number] | null>(
      (best, each) =>
        best === null || better(each.value, best.value) ? each : best,
      null,
    );
  const before = past.length ? mean(past) : 0;
  return {
    metric,
    days: all.length,
    average,
    high: pick(all, (a, b) => a > b),
    low: pick(settled, (a, b) => a < b),
    change:
      average !== null &&
      before > 0 &&
      Math.min(settled.length, past.length) >= COMPARE_DAYS
        ? average / before - 1
        : null,
  };
}

/** "Up 8% on the 30 days before", or null when it cannot be said. */
export function changeText(change: number | null, days: number): string | null {
  if (change === null) return null;
  const percent = Math.round(Math.abs(change) * 100);
  const before = `the ${days} days before`;
  if (percent === 0) return `Level with ${before}`;
  return `${change > 0 ? "Up" : "Down"} ${percent}% on ${before}`;
}

const WEEKDAYS = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
] as const;

/** The weekday with the highest average, once every weekday has two settled
 * days behind it. */
export function topWeekday(
  days: readonly string[],
  metric: PanelMetric,
): { name: string; average: number } | null {
  const byWeekday = WEEKDAYS.map((): Array<{ value: number }> => []);
  for (const reading of readingsOf(days.slice(1), metric))
    byWeekday[new Date(dateMs(reading.date)).getUTCDay()]!.push(reading);
  if (byWeekday.some((values) => values.length < 2)) return null;
  const averages = byWeekday.map(mean);
  const average = Math.max(...averages);
  return { name: WEEKDAYS[averages.indexOf(average)]!, average };
}

export type PanelPoint = {
  /** The day, or the first day of the week it stands for. */
  date: string;
  value: number | null;
  /** Days with a reading, and days in all. */
  readings: number;
  span: number;
};

/** The chart's points, oldest first: a day each, or a week's daily average
 * once the range is too long to tell days apart. */
export function panelPoints(
  days: readonly string[],
  metric: PanelMetric,
): PanelPoint[] {
  const size = days.length > 120 ? 7 : 1;
  const points: PanelPoint[] = [];
  // From the newest day back, so the last week is always a whole one.
  for (let at = 0; at < days.length; at += size) {
    const span = days.slice(at, at + size);
    const values = readingsOf(span, metric);
    points.push({
      date: span.at(-1)!,
      value: values.length ? mean(values) : null,
      readings: values.length,
      span: span.length,
    });
  }
  return points.reverse();
}

/** A clean scale: a floor, a ceiling and the lines between. Totals start at
 * zero; a level frames its own readings. */
export function panelScale(
  values: readonly number[],
  fromZero: boolean,
): { min: number; max: number; ticks: number[] } {
  const top = Math.max(...values);
  const bottom = fromZero ? 0 : Math.min(...values);
  const spread = top - bottom || Math.abs(top) * 0.1 || 1;
  const rough = spread / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= rough)! * power;
  // A flat level sits mid-chart rather than on the floor.
  const pad = !fromZero && top === bottom ? step : 0;
  const first = Math.floor((bottom - pad) / step);
  const last = Math.max(first + 1, Math.ceil((top + pad) / step));
  const ticks = Array.from({ length: last - first + 1 }, (_, index) =>
    Number(((first + index) * step).toPrecision(12)),
  );
  return { min: ticks[0]!, max: ticks.at(-1)!, ticks };
}

/** Runs of points a line may join. More than a week without a reading breaks
 * the line, so a long silence is never drawn as a trend. */
export function panelRuns(
  points: readonly PanelPoint[],
): Array<Array<{ index: number; value: number }>> {
  const runs: Array<Array<{ index: number; value: number }>> = [];
  const reach = 7 / Math.max(1, points.at(-1)?.span ?? 1);
  let last = -Infinity;
  points.forEach(({ value }, index) => {
    if (value === null) return;
    if (index - last > reach + 1) runs.push([]);
    runs.at(-1)!.push({ index, value });
    last = index;
  });
  return runs;
}

/** The days before one day that its totals are set beside. */
export const USUAL_DAYS = 30;

/** "12% above" or "8% below" the average of the 30 days before `date`. Null
 * for a level, or without enough days to call it usual. */
export function usualText(metric: PanelMetric, date: string): string | null {
  const value = metric.values.get(date);
  if (metric.kind !== "total" || value === undefined) return null;
  const past = readingsOf(rangeDays(shiftDate(date, -1), USUAL_DAYS), metric);
  const usual = past.length >= 7 ? mean(past) : 0;
  if (usual <= 0) return null;
  const percent = Math.round((value / usual - 1) * 100);
  if (percent === 0) return "As usual";
  return `${Math.abs(percent)}% ${percent > 0 ? "above" : "below"} usual`;
}
