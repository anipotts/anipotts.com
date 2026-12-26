/**
 * What Status says about System's `health.metrics` check: one hourly job whose
 * detail is exactly `ok`, or `missing:` and a comma list of the expected
 * metrics that did not arrive in the last 24 hours (`missing:steps,weight`).
 * Any other detail is unknown, never data. It is machine metadata, not a health
 * value, and the Health page does not read it: that page's freshness comes with
 * its panel (lib/private-reader-panel.ts).
 */

export const HEALTH_METRICS_ID = "health.metrics";

/** The metric words `missing:` may list, as Status names them.
 * Steps, distance, flights and active energy are expected today; weight
 * joins with the Withings collector. Sleep, heart rate and HRV have no
 * collector and are never expected. */
export const HEALTH_METRIC_LABELS = {
  steps: "Steps",
  distance: "Distance",
  flights: "Flights",
  active_energy: "Active energy",
  weight: "Weight",
} as const;
export type HealthMetricName = keyof typeof HEALTH_METRIC_LABELS;

export type HealthMetricsState =
  | { kind: "ok" }
  | { kind: "missing"; metrics: HealthMetricName[] }
  | { kind: "unknown" };

const UNKNOWN: HealthMetricsState = Object.freeze({ kind: "unknown" });

/** A `health.metrics` detail, strictly: `ok`, `missing:<known,...>`, or
 * unknown. A repeated or unlisted metric makes the whole detail unknown. */
export function parseHealthMetrics(
  detail: string | null | undefined,
): HealthMetricsState {
  if (detail === "ok") return { kind: "ok" };
  const match = /^missing:([a-z_]+(?:,[a-z_]+)*)$/.exec(detail ?? "");
  if (!match) return UNKNOWN;
  const names = match[1]!.split(",");
  if (
    new Set(names).size !== names.length ||
    !names.every((name) => Object.hasOwn(HEALTH_METRIC_LABELS, name))
  )
    return UNKNOWN;
  return { kind: "missing", metrics: names as HealthMetricName[] };
}

/** "Steps and weight not arrived in the last 24h", for Status' detail. */
export function healthMetricsText(state: HealthMetricsState): string | null {
  if (state.kind !== "missing") return null;
  const labels = state.metrics.map((name, index) =>
    index === 0
      ? HEALTH_METRIC_LABELS[name]
      : HEALTH_METRIC_LABELS[name].toLowerCase(),
  );
  const list =
    labels.length > 1
      ? `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`
      : labels[0]!;
  return `${list} not arrived in the last 24h`;
}
