/** The badge that marks sample data and replays. */
import React, { createContext, useContext } from "react";
import { Token } from "@astryxdesign/core/Token";
import { FlaskIcon, ClockCounterClockwiseIcon } from "@phosphor-icons/react";

/** Where a development page's data came from: the committed synthetic
 * samples, or a local replay of payloads captured from System (ignored by
 * git, never committed; lib/shell-fixtures.ts). */
export type FixtureOrigin = {
  replay: boolean;
  /** A replay read at its capture's moment (`?fixture=replay-frozen`);
   * otherwise a replay runs on the real clock. */
  frozen?: boolean;
  capturedAt: string | null;
  /** Which payloads a replay stood in for, each with its capture stamp.
   * Absent: every payload the page draws is the replay's. */
  payloads?: Partial<Record<"snapshot" | "events" | "sources", string | null>>;
};
export const SAMPLE_ORIGIN: FixtureOrigin = Object.freeze({
  replay: false,
  capturedAt: null,
});
export const FixtureOriginContext = createContext<FixtureOrigin>(SAMPLE_ORIGIN);

/** The one mark for development data: "Sample data" for the synthetic
 * samples, and a distinct "Replay" with the capture's age where the page
 * draws a replayed payload, so a replayed capture never passes for either
 * the sample or the live system, and a synthetic page never reads as a
 * replay. `from` names the payloads the page draws (none: only synthetic
 * samples). The screenshot guard refuses a page that carries Replay. */
export function SampleBadge({
  from,
}: {
  from?: readonly ("snapshot" | "events" | "sources")[];
}) {
  const origin = useContext(FixtureOriginContext);
  const drawn = from ?? [];
  const replayed = !origin.replay
    ? []
    : origin.payloads
      ? drawn.filter((payload) => payload in origin.payloads!)
      : drawn;
  if (replayed.length)
    return (
      <ReplayBadge
        capturedAt={
          replayed
            .map((payload) => origin.payloads?.[payload])
            .find((stamp) => typeof stamp === "string") ?? origin.capturedAt
        }
      />
    );
  return (
    <span className="workspace-fixture" data-fixture="sample">
      <Token
        size="sm"
        color="default"
        label="Sample data"
        className="workspace-sample"
        icon={<FlaskIcon weight="regular" size={14} aria-hidden="true" />}
      />
    </span>
  );
}

/** A capture's moment in Eastern Time, as the page's clock reads. */
const EASTERN_STAMP = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "Sep 22, 2:01 PM ET", assembled from its parts: engines join the date
 * and the time differently (WebKit writes "Sep 22 at 2:01 PM"), and the
 * server's text must be the browser's. */
function easternStamp(ms: number): string {
  const part = Object.fromEntries(
    EASTERN_STAMP.formatToParts(ms).map((item) => [item.type, item.value]),
  );
  return `${part.month} ${part.day}, ${part.hour}:${part.minute} ${part.dayPeriod} ET`;
}

function ReplayBadge({ capturedAt }: { capturedAt: string | null }) {
  const at = Date.parse(capturedAt ?? "");
  // A replay's page runs its clock from the capture's own moment, so an age
  // measured on the real clock would disagree with the clock beside it: the
  // capture reads as the Eastern moment it was taken.
  const stamp = Number.isFinite(at) ? easternStamp(at) : "";
  return (
    <span
      className="workspace-fixture"
      data-fixture="replay"
      title={capturedAt ? `Captured ${capturedAt}` : undefined}
    >
      <Token
        size="sm"
        color="default"
        label={stamp ? `Replay, captured ${stamp}` : "Replay"}
        className="workspace-sample"
        icon={
          <ClockCounterClockwiseIcon
            weight="regular"
            size={14}
            aria-hidden="true"
          />
        }
      />
    </span>
  );
}
