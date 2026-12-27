/** The arithmetic every chart shares. Pure, and it never fills a gap. */

/** Runs of points a line may join. More than `reach` empty points between
 * two readings breaks the line, so a silence is never drawn as a trend. */
export function chartRuns(
  values: ReadonlyArray<number | null>,
  reach: number,
): Array<Array<{ index: number; value: number }>> {
  const runs: Array<Array<{ index: number; value: number }>> = [];
  let last = -Infinity;
  values.forEach((value, index) => {
    if (value === null) return;
    if (index - last > reach + 1) runs.push([]);
    runs.at(-1)!.push({ index, value });
    last = index;
  });
  return runs;
}

export type ChartScale = { min: number; max: number; ticks: number[] };

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** Steps a clock divides into evenly, so no tick reads "2m 47s". */
const STEPS = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30].map((n) => n * SECOND),
  ...[1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 6, 12, 24].map((n) => n * HOUR),
];

/** A clean scale for spans of time, in milliseconds. Time that adds up
 * starts at zero; a run's length frames its own readings. */
export function durationScale(
  values: readonly number[],
  fromZero: boolean,
): ChartScale {
  const top = Math.max(...values);
  const bottom = fromZero ? 0 : Math.min(...values);
  const rough = (top - bottom || top * 0.1 || 1) / 3;
  const step =
    STEPS.find((each) => each >= rough) ??
    Math.ceil(rough / (24 * HOUR)) * 24 * HOUR;
  const first = Math.floor(bottom / step);
  const last = Math.max(first + 1, Math.ceil(top / step));
  const ticks = Array.from(
    { length: last - first + 1 },
    (_, index) => (first + index) * step,
  );
  return { min: ticks[0]!, max: ticks.at(-1)!, ticks };
}
