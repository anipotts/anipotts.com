import { describe, expect, it } from "vitest";
import {
  HEALTH_METRICS,
  healthLevel,
  healthPoints,
  healthRuns,
  healthScale,
  rangeDays,
  usualText,
} from "./health-summary";
import type { HealthDay } from "./private-reader-health";

// Synthetic values only.
const day = (date: string, values: Partial<HealthDay>): HealthDay =>
  ({ date, ...values }) as HealthDay;
const steps = HEALTH_METRICS.find(({ key }) => key === "steps")!;
const dates = (from: number, count: number, value: number) =>
  Array.from({ length: count }, (_, index) =>
    day(new Date(Date.UTC(2026, 8, from - index)).toISOString().slice(0, 10), {
      steps: value,
    }),
  );
const data = (items: HealthDay[]) => ({
  items,
  observedAt: "2026-09-22T12:00:00Z",
  latest: {},
});

describe("health summaries", () => {
  it("ends the range on the reply's Eastern day, gaps kept", () => {
    const days = rangeDays(
      { items: [], observedAt: "2026-09-22T02:00:00Z" },
      7,
    );
    expect(days.map(({ date }) => date)).toEqual([
      "2026-09-21",
      "2026-09-20",
      "2026-09-19",
      "2026-09-18",
      "2026-09-17",
      "2026-09-16",
      "2026-09-15",
    ]);
  });

  it("averages only days that arrived, and leaves today out", () => {
    const level = healthLevel(
      data([
        day("2026-09-22", { steps: 10 }),
        day("2026-09-21", { steps: 2000 }),
        day("2026-09-19", { steps: 4000 }),
      ]),
      steps,
      7,
    );
    expect(level).toMatchObject({
      average: 3000,
      days: 3,
      low: { value: 2000 },
      change: null,
    });
  });

  it("compares with the range before only when both have enough days", () => {
    const items = [...dates(21, 6, 1100), ...dates(14, 6, 1000)];
    expect(healthLevel(data(items), steps, 7).change).toBeCloseTo(0.1);
    expect(healthLevel(data(items.slice(0, 8)), steps, 7).change).toBeNull();
  });

  it("charts a long range by week, a silent week as a gap", () => {
    const points = healthPoints(
      rangeDays(data(dates(22, 7, 500)), 365),
      "steps",
    );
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
      healthRuns([at(1), ...Array(length).fill(at(null)), at(2)]).length;
    expect(gap(7)).toBe(1);
    expect(gap(8)).toBe(2);
  });

  it("frames totals from zero and a flat level around itself", () => {
    expect(healthScale([3200, 11598], true)).toMatchObject({
      min: 0,
      max: 15000,
    });
    const flat = healthScale([160, 160], false);
    expect(flat.min).toBeLessThan(160);
    expect(flat.max).toBeGreaterThan(160);
  });

  it("calls a day usual only with a week behind it", () => {
    const today = day("2026-09-22", { steps: 1200 });
    expect(usualText(dates(21, 7, 1000), steps, today)).toBe("20% above usual");
    expect(usualText(dates(21, 6, 1000), steps, today)).toBeNull();
  });
});
