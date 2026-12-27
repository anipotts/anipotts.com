import { describe, expect, it } from "vitest";
import { chartRuns, durationScale } from "./chart";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("chart runs", () => {
  it("joins readings across a short gap and breaks on a longer one", () => {
    const values = (gap: number) => [1, ...Array(gap).fill(null), 2];
    expect(chartRuns(values(7), 7)).toHaveLength(1);
    expect(chartRuns(values(8), 7)).toHaveLength(2);
    expect(chartRuns(values(1), 0)).toHaveLength(2);
    expect(chartRuns([null, null], 7)).toEqual([]);
  });
});

describe("a scale of time", () => {
  it("starts time that adds up at zero, on steps a clock uses", () => {
    expect(durationScale([0, 25 * MINUTE, 124 * MINUTE], true).ticks).toEqual([
      0,
      HOUR,
      2 * HOUR,
      3 * HOUR,
    ]);
    expect(durationScale([0, 24 * HOUR], true).max).toBe(24 * HOUR);
  });

  it("frames a run's length around its own readings", () => {
    const { min, max, ticks } = durationScale([61_000, 74_000], false);
    expect([min, max]).toEqual([60_000, 75_000]);
    expect(new Set(ticks.slice(1).map((t, i) => t - ticks[i]!)).size).toBe(1);
  });

  it("still has room when every run took the same time", () => {
    const { min, max } = durationScale([5000, 5000], false);
    expect(max).toBeGreaterThan(min);
    expect(durationScale([0], false).max).toBeGreaterThan(0);
  });
});
