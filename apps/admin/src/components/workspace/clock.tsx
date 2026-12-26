/** The Eastern time clock on every title line. */
import React, { useSyncExternalStore } from "react";
import { useLiveText } from "../../lib/live-clock";

const EASTERN_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const EASTERN_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

const EASTERN_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** Minutes east of UTC for a moment in New York: -240 in summer. */
function easternOffset(ms: number): number {
  const parts = Object.fromEntries(
    EASTERN_PARTS.formatToParts(ms).map((part) => [part.type, part.value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((local - Math.floor(ms / 1000) * 1000) / 60_000);
}

/** "3:55:12 PM ET": the clock time in America/New_York, to the second. */
export function easternClockText(ms: number): string {
  return `${EASTERN_TIME.format(ms)} ET`;
}

/** "Tuesday, September 22, 2026, UTC-04:00": the day and the offset. */
export function easternClockTitle(ms: number): string {
  const offset = easternOffset(ms);
  const sign = offset < 0 ? "-" : "+";
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
  const minutes = String(Math.abs(offset) % 60).padStart(2, "0");
  return `${EASTERN_DATE.format(ms)}, UTC${sign}${hours}:${minutes}`;
}

/**
 * The live Eastern Time clock on every workspace page's title line. It reads
 * the one shared clock every relative time reads (lib/live-clock.ts), so
 * "12s ago" and the clock tick together and never disagree. Quiet: no label,
 * tabular figures, the full date and UTC offset as its tooltip. The server
 * writes its own second; the browser's replaces it on hydration.
 */
const AMBIENT_CLOCK_QUERY = "(min-width: 1024px)";
const subscribeClockViewport = (listener: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(AMBIENT_CLOCK_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const clockViewport = () =>
  typeof window.matchMedia !== "function" ||
  window.matchMedia(AMBIENT_CLOCK_QUERY).matches;
const serverClockViewport = () => true;

/** Remove ambient clock subscriptions on small screens. Freshness ages use
 * their own shared-clock subscriptions and continue updating. */
export function EasternClock({ now }: { now?: number }) {
  const visible = useSyncExternalStore(
    subscribeClockViewport,
    clockViewport,
    serverClockViewport,
  );
  return visible ? <LiveEasternClock now={now} /> : null;
}

function LiveEasternClock({ now }: { now?: number }) {
  const text = useLiveText(easternClockText, Date.now(), now);
  const title = useLiveText((live) => easternClockTitle(live), Date.now(), now);
  return (
    <time className="workspace-clock" title={title} suppressHydrationWarning>
      {text}
    </time>
  );
}
