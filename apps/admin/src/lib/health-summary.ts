import type {
  HealthDaily,
  HealthDay,
  HealthMetricKey,
} from "./private-reader-health";

/**
 * What the Health page says about the days System has: which readings have
 * ever arrived, each one's level over a range beside the range before it, and
 * the points its chart draws. Pure and in memory; a missing day is always
 * missing, never a zero, and nothing here judges a value as good or bad.
 */

export type HealthMetric = {
  key: HealthMetricKey;
  label: string;
  /** The label inside a sentence. */
  noun: string;
  group: "Movement" | "Body" | "Heart" | "Sleep";
  /** Follows the figure: "mi". Empty where the label says it. */
  unit: string;
  digits: number;
  /** A day's total is a bar from zero. A level is a line on its own range. */
  kind: "total" | "level";
};

const metric = (
  key: HealthMetricKey,
  label: string,
  group: HealthMetric["group"],
  unit: string,
  digits: number,
  kind: HealthMetric["kind"],
  noun = label.toLowerCase(),
): HealthMetric => ({ key, label, noun, group, unit, digits, kind });

/** Every reading the page can show, in its order. */
export const HEALTH_METRICS: readonly HealthMetric[] = [
  metric("steps", "Steps", "Movement", "", 0, "total"),
  metric("distance_mi", "Distance", "Movement", "mi", 1, "total"),
  metric("flights", "Flights climbed", "Movement", "", 0, "total"),
  metric("active_kcal", "Active energy", "Movement", "kcal", 0, "total"),
  metric("walking_speed_mph", "Walking speed", "Movement", "mph", 1, "level"),
  metric("sleep_h", "Sleep", "Sleep", "h", 1, "total"),
  metric("weight_lbs", "Weight", "Body", "lb", 1, "level"),
  metric("body_fat_pct", "Body fat", "Body", "%", 1, "level"),
  metric("hr_avg_bpm", "Heart rate", "Heart", "bpm", 0, "level"),
  metric("resting_hr_bpm", "Resting heart rate", "Heart", "bpm", 0, "level"),
  metric("hrv_avg_ms", "Heart rate variability", "Heart", "ms", 0, "level"),
  metric("spo2_avg_pct", "Blood oxygen", "Heart", "%", 0, "level"),
];

/** What one day's panel adds under the reading it belongs to. */
export const HEALTH_DETAILS: readonly HealthMetric[] = [
  metric("hr_min_bpm", "Lowest heart rate", "Heart", "bpm", 0, "level"),
  metric("hr_max_bpm", "Highest heart rate", "Heart", "bpm", 0, "level"),
  metric("sleep_deep_h", "Deep sleep", "Sleep", "h", 1, "total"),
  metric("sleep_core_h", "Core sleep", "Sleep", "h", 1, "total"),
  metric("sleep_rem_h", "REM sleep", "Sleep", "h", 1, "total"),
  metric("sleep_awake_h", "Awake", "Sleep", "h", 1, "total"),
];

const FORMATS = [0, 1].map(
  (digits) =>
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }),
);

/** "8,412", "3.2". */
export const healthFigure = (metric: HealthMetric, value: number) =>
  FORMATS[metric.digits]!.format(value);

/** "8,412", "3.2 mi", "97%". */
export function healthValue(metric: HealthMetric, value: number): string {
  const figure = healthFigure(metric, value);
  if (!metric.unit) return figure;
  return metric.unit === "%" ? `${figure}%` : `${figure} ${metric.unit}`;
}

const DAY_MS = 86_400_000;
const EASTERN_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** The calendar date `by` days from `date`. */
export const shiftDate = (date: string, by: number) =>
  new Date(dateMs(date) + by * DAY_MS).toISOString().slice(0, 10);

export type RangeDay = { date: string; item: HealthDay | null };

/** The last `days` calendar days, newest first, ending at the reply's own day
 * in Eastern Time. `before` steps back that many whole ranges. */
export function rangeDays(
  data: Pick<HealthDaily, "items" | "observedAt">,
  days: number,
  before = 0,
): RangeDay[] {
  const byDate = new Map(data.items.map((item) => [item.date, item]));
  const end = shiftDate(
    EASTERN_DATE.format(Date.parse(data.observedAt)),
    -before * days,
  );
  return Array.from({ length: days }, (_, index) => {
    const date = shiftDate(end, -index);
    return { date, item: byDate.get(date) ?? null };
  });
}

/** Whether a day holds any reading at all. */
export const hasReading = (item: HealthDay | null): item is HealthDay =>
  item !== null &&
  [...HEALTH_METRICS, ...HEALTH_DETAILS].some(({ key }) => item[key] !== null);

const valuesOf = (days: readonly RangeDay[], key: HealthMetricKey) =>
  days.flatMap(({ date, item }) => {
    const value = item?.[key] ?? null;
    return value === null ? [] : [{ date, value }];
  });

const mean = (values: ReadonlyArray<{ value: number }>) =>
  values.reduce((sum, { value }) => sum + value, 0) / values.length;

/** The fewest days either side needs before two ranges are compared. */
const COMPARE_DAYS = 4;

export type HealthLevel = {
  metric: HealthMetric;
  /** Days of the range with a reading. */
  days: number;
  /** The mean of the days that have a reading; null when none does. */
  average: number | null;
  high: { date: string; value: number } | null;
  low: { date: string; value: number } | null;
  /** The newest reading ever, in the range or not. */
  latest: { date: string; value: number } | null;
  /** Change of the average from the range before, as a fraction. Null when
   * today is all there is, or either range has too few days. */
  change: number | null;
};

/** One reading over a range. Today is still filling up, so its totals count
 * for the chart and the table but not for an average, a low or a change. */
export function healthLevel(
  data: Pick<HealthDaily, "items" | "observedAt" | "latest">,
  metric: HealthMetric,
  days: number,
): HealthLevel {
  const range = rangeDays(data, days);
  const all = valuesOf(range, metric.key);
  const settled =
    metric.kind === "total" ? valuesOf(range.slice(1), metric.key) : all;
  const past = valuesOf(rangeDays(data, days, 1), metric.key);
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
    latest: data.latest[metric.key] ?? null,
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
  days: readonly RangeDay[],
  key: HealthMetricKey,
): { name: string; average: number } | null {
  const byWeekday = WEEKDAYS.map((): Array<{ value: number }> => []);
  for (const reading of valuesOf(days.slice(1), key))
    byWeekday[new Date(dateMs(reading.date)).getUTCDay()]!.push(reading);
  if (byWeekday.some((values) => values.length < 2)) return null;
  const averages = byWeekday.map(mean);
  const average = Math.max(...averages);
  return { name: WEEKDAYS[averages.indexOf(average)]!, average };
}

export type HealthPoint = {
  /** The day, or the first day of the week it stands for. */
  date: string;
  value: number | null;
  /** Days with a reading, and days in all. */
  readings: number;
  span: number;
};

/** The chart's points, oldest first: a day each, or a week's daily average
 * once the range is too long to tell days apart. */
export function healthPoints(
  days: readonly RangeDay[],
  key: HealthMetricKey,
): HealthPoint[] {
  const size = days.length > 120 ? 7 : 1;
  const points: HealthPoint[] = [];
  // From the newest day back, so the last week is always a whole one.
  for (let at = 0; at < days.length; at += size) {
    const span = days.slice(at, at + size);
    const values = valuesOf(span, key);
    points.push({
      date: span.at(-1)!.date,
      value: values.length ? mean(values) : null,
      readings: values.length,
      span: span.length,
    });
  }
  return points.reverse();
}

/** A clean scale: a floor, a ceiling and the lines between. Totals start at
 * zero; a level frames its own readings. */
export function healthScale(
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
export function healthRuns(
  points: readonly HealthPoint[],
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
export function usualText(
  items: readonly HealthDay[],
  metric: HealthMetric,
  day: HealthDay,
): string | null {
  const value = day[metric.key];
  if (metric.kind !== "total" || value === null) return null;
  const from = shiftDate(day.date, -USUAL_DAYS);
  const past = valuesOf(
    items
      .filter((item) => item.date >= from && item.date < day.date)
      .map((item) => ({ date: item.date, item })),
    metric.key,
  );
  const usual = past.length >= 7 ? mean(past) : 0;
  if (usual <= 0) return null;
  const percent = Math.round((value / usual - 1) * 100);
  if (percent === 0) return "As usual";
  return `${Math.abs(percent)}% ${percent > 0 ? "above" : "below"} usual`;
}
