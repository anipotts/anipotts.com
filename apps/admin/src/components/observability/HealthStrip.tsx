import React from "react";
import { HStack } from "@astryxdesign/core/HStack";
import {
  OPS_STRIP_DAYS,
  opsHealthyText,
  type OpsDay,
  type OpsHistory,
} from "../../lib/ops-insights";
import { durationText } from "../workspace/format";
import { badgeFor } from "../workspace/Workspace";

/** A day key as "Dec 24". */
export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

function dayText({ day, state, problemMs }: OpsDay): string {
  if (!state) return `${shortDay(day)}: not recorded`;
  const label = badgeFor("ops", state).label;
  const lasted = problemMs > 0 ? durationText(problemMs) : null;
  return `${shortDay(day)}: ${label}${lasted ? ` for ${lasted}` : ""}`;
}

/** The strip in one sentence, for assistive technology. */
export function stripText({ days, healthy }: OpsHistory): string {
  if (healthy === null) return `Last ${days.length} days not recorded`;
  const bad = days.filter((day) => day.problemMs > 0).length;
  return `Last ${days.length} days: healthy ${opsHealthyText(healthy)} of the time, ${
    bad ? `problems on ${bad} ${bad === 1 ? "day" : "days"}` : "no problems"
  }`;
}

/**
 * One tick per day, oldest first, today last: the day's worst state as its
 * colour and its height, so a bad day stands up from the line in any light
 * and without colour. A day with no evidence is a faint dot, never ok. Each
 * tick's tooltip says the day, its state and how long it lasted.
 */
export function HealthStrip({
  history,
  wide = false,
}: {
  /** Null while the events are being read: the same line, all faint. */
  history: OpsHistory | null;
  /** Fill the width, for a panel. */
  wide?: boolean;
}) {
  return (
    <HStack
      as="span"
      gap={0.5}
      vAlign="end"
      className="ops-strip"
      data-wide={wide || undefined}
      role="img"
      aria-label={history ? stripText(history) : "Reading history"}
    >
      {history
        ? history.days.map((day) => (
            <span
              key={day.day}
              className="ops-strip-day"
              title={dayText(day)}
              data-state={day.state ?? undefined}
            />
          ))
        : Array.from({ length: OPS_STRIP_DAYS }, (_, index) => (
            <span key={index} className="ops-strip-day" />
          ))}
    </HStack>
  );
}
