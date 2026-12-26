import type { Panel } from "./private-reader-panel";
import { rangeDays } from "./panel-summary";

/**
 * A panel's shape with none of its readings, for while "Hide private" is on.
 * Every reading that ever arrived has one on every day, all the same, so
 * neither a chart's shape nor its gaps say anything. The page draws bars where
 * the figures go; a place it missed would show this 1, not a reading.
 */
export function coverPanel(panel: Panel): Panel {
  const values = new Map(
    rangeDays(panel.today, panel.days)
      .reverse()
      .map((date) => [date, 1]),
  );
  return {
    ...panel,
    metrics: panel.metrics.map((metric) => ({
      ...metric,
      stale: false,
      latest: metric.latest && { date: panel.today, value: 1 },
      values: metric.latest ? values : new Map(),
    })),
  };
}
