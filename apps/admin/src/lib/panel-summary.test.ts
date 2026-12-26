import { describe, expect, it } from "vitest";
import type { PanelMetric } from "./private-reader-panel";
import {
  panelLevel,
  panelNoun,
  panelPoints,
  panelRuns,
  panelScale,
  panelValue,
  rangeDays,
  usualText,
} from "./panel-summary";

// Synthetic values only.
const TODAY = "2026-09-22";
const metric = (
  values: Array<[string, number]>,
  over: Partial<PanelMetric> = {},
): PanelMetric => ({
  key: "sample",
  label: "Sample",
  group: "Samples",
  unit: "",
  digits: 0,
  kind: "total",
  icon: "star",
  detail: false,
  stale: false,
  latest: null,
  values: new Map(values),
  ...over,
});
/** `count` days back from September `from`, each at `value`. */
const run = (from: number, count: number, value: number) =>
  Array.from({ length: count }, (_, index): [string, number] => [
    new Date(Date.UTC(2026, 8, from - index)).toISOString().slice(0, 10),
    value,
  ]);

describe("panel summaries", () => {
  it("ends the range on the service's own day, across a month", () => {
    expect(rangeDays("2026-09-02", 4)).toEqual([
      "2026-09-02",
      "2026-09-01",
      "2026-08-31",
      "2026-08-30",
    ]);
    expect(rangeDays("2026-09-02", 2, 1)).toEqual(["2026-08-31", "2026-08-30"]);
  });

  it("averages only days that arrived, and leaves today out of a total", () => {
    const values: Array<[string, number]> = [
      ["2026-09-22", 10],
      ["2026-09-21", 2000],
      ["2026-09-19", 4000],
    ];
    expect(panelLevel(TODAY, metric(values), 7)).toMatchObject({
      average: 3000,
      days: 3,
      low: { value: 2000 },
      change: null,
    });
    expect(
      panelLevel(TODAY, metric(values, { kind: "level" }), 7).low,
    ).toMatchObject({ value: 10 });
  });

  it("compares with the range before only when both have enough days", () => {
    const values = [...run(21, 6, 1100), ...run(14, 6, 1000)];
    expect(panelLevel(TODAY, metric(values), 7).change).toBeCloseTo(0.1);
    expect(panelLevel(TODAY, metric(values.slice(0, 8)), 7).change).toBeNull();
  });

  it("charts a long range by week, a silent week as a gap", () => {
    const points = panelPoints(rangeDays(TODAY, 365), metric(run(22, 7, 500)));
    expect(points).toHaveLength(53);
    expect(points.at(-1)).toMatchObject({ value: 500, readings: 7, span: 7 });
    expect(points[0]!.value).toBeNull();
  });

  it("breaks a line after a week without readings", () => {
    const at = (value: number | null) => ({
      date: "2026-09-01",
      value,
      readings: value === null ? 0 : 1,
      span: 1,
    });
    const gap = (length: number) =>
      panelRuns([at(1), ...Array(length).fill(at(null)), at(2)]).length;
    expect(gap(7)).toBe(1);
    expect(gap(8)).toBe(2);
  });

  it("frames totals from zero and a flat level around itself", () => {
    expect(panelScale([3200, 11598], true)).toMatchObject({
      min: 0,
      max: 15000,
    });
    const flat = panelScale([160, 160], false);
    expect(flat.min).toBeLessThan(160);
    expect(flat.max).toBeGreaterThan(160);
  });

  it("calls a day usual only with a week behind it", () => {
    const today: [string, number] = [TODAY, 1200];
    expect(usualText(metric([today, ...run(21, 7, 1000)]), TODAY)).toBe(
      "20% above usual",
    );
    expect(usualText(metric([today, ...run(21, 6, 1000)]), TODAY)).toBeNull();
  });

  it("writes a figure as its metric asks, and its name mid-sentence", () => {
    expect(panelValue(metric([], { digits: 2, unit: "kWh" }), 3)).toBe(
      "3.00 kWh",
    );
    expect(panelValue(metric([], { unit: "%" }), 97.4)).toBe("97%");
    expect(panelNoun(metric([], { label: "Blood oxygen" }))).toBe(
      "blood oxygen",
    );
    expect(panelNoun(metric([], { label: "REM sleep" }))).toBe("REM sleep");
  });
});
