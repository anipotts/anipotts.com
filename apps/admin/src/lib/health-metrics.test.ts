import { describe, expect, it } from "vitest";
import { healthMetricsText, parseHealthMetrics } from "./health-metrics";

describe("health.metrics", () => {
  it("reads exactly ok or a list of known metrics", () => {
    expect(parseHealthMetrics("ok")).toEqual({ kind: "ok" });
    expect(parseHealthMetrics("missing:steps,weight")).toEqual({
      kind: "missing",
      metrics: ["steps", "weight"],
    });
    expect(parseHealthMetrics("missing:active_energy")).toEqual({
      kind: "missing",
      metrics: ["active_energy"],
    });
  });

  it.each([
    "OK",
    "missing:",
    "missing:steps,",
    "missing:steps,steps",
    "missing:heart_rate",
    "missing: steps",
    "missing:steps;weight",
    "steps 4000",
    "",
    null,
    undefined,
  ])("reads %j as unknown, never as data", (detail) => {
    expect(parseHealthMetrics(detail)).toEqual({ kind: "unknown" });
  });

  it("says what did not arrive", () => {
    expect(healthMetricsText(parseHealthMetrics("missing:steps"))).toBe(
      "Steps not arrived in the last 24h",
    );
    expect(
      healthMetricsText(parseHealthMetrics("missing:steps,distance,weight")),
    ).toBe("Steps, distance and weight not arrived in the last 24h");
    expect(healthMetricsText(parseHealthMetrics("ok"))).toBeNull();
  });
});
