/** Relative times, due times and day headings. */
import React, { memo } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { useLiveText, relativeAgo } from "../../lib/live-clock";
import { dueText, dayLabel, ADMIN_TIME_ZONE } from "./format";
import { NoValue } from "./cells";

/** The due text is the time element's own child, so a render on either
 * side of a minute boundary is not a hydration error. */
function LiveDue({
  at,
  now,
  graceS,
}: {
  at: number;
  now?: number;
  graceS: number;
}) {
  const text = useLiveText(
    (live) => dueText(at, live, graceS).text,
    Date.now(),
    now,
  );
  const absolute = `Due ${absoluteTime(at)}`;
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={absolute}
      aria-label={absolute}
      className="workspace-time workspace-due"
      data-overdue={text.endsWith("overdue") ? "true" : undefined}
      suppressHydrationWarning
    >
      {text}
    </time>
  );
}

/** When something is next due, live from the shared clock: "in 12m", then
 * "due now" for `graceS` seconds (a minute by default, since System samples
 * every 15 seconds), then "3m overdue" in the warning ink. */
function DueTimeCell({
  value,
  now,
  graceS = 60,
  empty,
}: {
  value: string | number | null | undefined;
  now?: number;
  graceS?: number;
  empty?: string;
}) {
  const ms = typeof value === "number" ? value : Date.parse(value ?? "");
  if (value == null || value === "" || !Number.isFinite(ms))
    return <NoValue text={empty} />;
  return <LiveDue at={ms} now={now} graceS={graceS} />;
}

export const DueTime = memo(
  DueTimeCell,
  (previous, next) =>
    previous.value === next.value &&
    previous.now === next.now &&
    previous.graceS === next.graceS &&
    previous.empty === next.empty,
);

function LiveDay({ day, now }: { day: string; now?: number }) {
  const text = useLiveText((live) => dayLabel(day, live), Date.now(), now);
  return <>{text}</>;
}

/** A day group's heading text from a `dayKey`: "Today", "Yesterday", "Mon,
 * Sep 21". Live, so Today turns into Yesterday at midnight. */
export function DayLabel({ day, now }: { day: string; now?: number }) {
  return (
    <time
      dateTime={day || undefined}
      className="workspace-day"
      suppressHydrationWarning
    >
      <LiveDay day={day} now={now} />
    </time>
  );
}

/** A day heading for an activity list that is not a table. In a DataTable,
 * pass `groupBy={(row) => dayKey(row.at)}` and `groupLabel` a DayLabel. */
export function DayHeader({
  day,
  now,
  level = 3,
}: {
  day: string;
  now?: number;
  level?: 2 | 3 | 4;
}) {
  return (
    <Heading level={level} className="workspace-day-header">
      <DayLabel day={day} now={now} />
    </Heading>
  );
}

const ABSOLUTE = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: ADMIN_TIME_ZONE,
});
const DATE_ONLY = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: ADMIN_TIME_ZONE,
});
const TIME_ONLY = new Intl.DateTimeFormat("en-US", {
  timeStyle: "short",
  timeZone: ADMIN_TIME_ZONE,
});

/** The absolute time, Eastern (the page clock's zone) and UTC, for a
 * tooltip and accessible name. */
function absoluteTime(ms: number): string {
  return `${ABSOLUTE.format(ms)} ET, ${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function LiveAgo({ at, now }: { at: number; now?: number }) {
  const text = useLiveText((live) => relativeAgo(at, live), Date.now(), now);
  return <>{text}</>;
}

/** A time as people read it: relative and live from the one shared clock,
 * with the absolute local and UTC time as its tooltip and accessible name.
 * Never a raw ISO string. Tabular and on one line. `date` and `time` show
 * the calendar day or the clock time instead, for lists grouped by day. */
function RelativeTimeCell({
  value,
  empty = "Not recorded",
  format = "relative",
  label,
  now,
}: {
  value: string | number | null | undefined;
  empty?: string;
  format?: "relative" | "date" | "time";
  /** What the time is, such as "Local edit", before the absolute time. */
  label?: string;
  /** A fixed clock (a fixture read at its own moment, a test): the text
   * never ticks. */
  now?: number;
}) {
  const ms = typeof value === "number" ? value : Date.parse(value ?? "");
  if (value == null || value === "" || !Number.isFinite(ms))
    return (
      <Text color="secondary" className="workspace-time">
        {empty}
      </Text>
    );
  const absolute = label ? `${label}: ${absoluteTime(ms)}` : absoluteTime(ms);
  return (
    <time
      dateTime={new Date(ms).toISOString()}
      title={absolute}
      aria-label={format === "relative" ? absolute : undefined}
      className="workspace-time"
      suppressHydrationWarning
    >
      {format === "date" ? (
        DATE_ONLY.format(ms)
      ) : format === "time" ? (
        TIME_ONLY.format(ms)
      ) : (
        <LiveAgo at={ms} now={now} />
      )}
    </time>
  );
}

/** Skips renders while the value is unchanged; the shared clock still
 * advances the relative text. */
export const RelativeTime = memo(
  RelativeTimeCell,
  (previous, next) =>
    previous.value === next.value &&
    previous.empty === next.empty &&
    previous.format === next.format &&
    previous.label === next.label &&
    previous.now === next.now,
);
