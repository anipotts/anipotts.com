import React from "react";
import { HStack } from "@astryxdesign/core/HStack";
import {
  OPS_STRIP_DAYS,
  opsDayTone,
  opsHealthyText,
  type OpsDay,
  type OpsHistory,
} from "../../lib/ops-insights";
import { durationText } from "../workspace/format";
import { badgeFor, ChartKey } from "../workspace/Workspace";

/** A day key as "Dec 24". */
export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

function dayText({ day, state, problemMs, paused }: OpsDay): string {
  if (!state) return `${shortDay(day)}: not recorded`;
  if (paused && !problemMs) return `${shortDay(day)}: Paused`;
  const label = badgeFor("ops", state).label;
  const lasted = problemMs > 0 ? durationText(problemMs) : null;
  return `${shortDay(day)}: ${label}${lasted ? ` for ${lasted}` : ""}`;
}

/** The strip in one sentence, for assistive technology. */
export function stripText({ days, healthy }: OpsHistory): string {
  if (healthy === null && days.some((day) => day.paused))
    return `Last ${days.length} days: paused`;
  if (healthy === null) return `Last ${days.length} days not recorded`;
  const bad = days.filter((day) => day.problemMs > 0).length;
  return `Last ${days.length} days: healthy ${opsHealthyText(healthy)} of the time, ${
    bad ? `problems on ${bad} ${bad === 1 ? "day" : "days"}` : "no problems"
  }`;
}

/**
 * One block per day, oldest first, today last, coloured by how long the day
 * had a problem (opsDayTone), with the healthy share beside it in figures so
 * colour is never the only sign. A day with no evidence is a faint block,
 * never ok. Each block's tooltip says the day, its state and how long.
 */
export function HealthStrip({
  history,
}: {
  /** Null while the events are being read: the same line, all faint. */
  history: OpsHistory | null;
}) {
  return (
    <HStack as="span" gap={2} vAlign="center" className="ops-strip">
      <HStack
        as="span"
        gap={0.5}
        role="img"
        aria-label={history ? stripText(history) : "Reading history"}
      >
        {history
          ? history.days.map((day) => (
              <span
                key={day.day}
                className="ops-strip-day"
                title={dayText(day)}
                data-tone={opsDayTone(day) ?? undefined}
              />
            ))
          : Array.from({ length: OPS_STRIP_DAYS }, (_, index) => (
              <span key={index} className="ops-strip-day" />
            ))}
      </HStack>
      {history?.healthy != null && (
        <span className="ops-strip-share workspace-figure" aria-hidden="true">
          {opsHealthyText(history.healthy)}
        </span>
      )}
    </HStack>
  );
}

/** What the blocks' colours mean, under the table that draws them. */
export function HealthStripKey() {
  return (
    <ChartKey
      className="ops-strip-key"
      items={[
        ["good", "Problems under 30 minutes"],
        ["warning", "30 minutes to an hour"],
        ["bad", "Over an hour"],
      ]}
    />
  );
}
