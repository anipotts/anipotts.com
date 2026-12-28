/**
 * What Observability concludes from the snapshot and the events, beyond
 * listing them: a daily health strip per entry, how much of that time was
 * healthy, which checks belong to which machine, what is off on purpose, and
 * which events are routine. Pure, and it never fills a gap: a day with no
 * evidence is null, never ok.
 */
import { dayKey } from "../components/workspace/format";
import {
  OPS_PROBLEM_STATES,
  worse,
  type OpsEvent,
  type OpsRunEvent,
  type OpsTransitionEvent,
} from "./ops-events";
import { opsIsHost, type OpsServiceView, type OpsState } from "./ops-v1";
import {
  opsRunCount,
  opsRuns,
  opsUnverified,
  type OpsActivityRow,
} from "./ops-view";

/** Days a health strip covers. */
export const OPS_STRIP_DAYS = 14;

/** Worst first: what a day reads as when it held several states. */
const WORST: readonly OpsState[] = [
  "failing",
  "degraded",
  "stale",
  "unknown",
  "asleep",
  "ok",
];
const worst = (a: OpsState | null, b: OpsState): OpsState =>
  a === null || WORST.indexOf(b) < WORST.indexOf(a) ? b : a;

/** The last `count` Eastern calendar days, oldest first, today last. */
export function opsDayKeys(now: number, count = OPS_STRIP_DAYS): string[] {
  const [year, month, day] = dayKey(now).split("-").map(Number);
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(year!, month! - 1, day! - (count - 1 - index)))
      .toISOString()
      .slice(0, 10),
  );
}

export type OpsDay = {
  day: string;
  /** The worst state seen that day, or null when nothing was recorded. */
  state: OpsState | null;
  /** Milliseconds of that day in a problem state, a pause on purpose left
   * out. */
  problemMs: number;
  /** Set when some of the day was paused on purpose. */
  paused?: true;
};

export type OpsHistory = {
  days: OpsDay[];
  /** Share of the recorded time (0 to 1) not in a problem state, or null
   * when nothing was recorded. */
  healthy: number | null;
  /** How many separate problems touched these days. */
  incidents: number;
};

const MINUTE = 60_000;
/** Problem time that turns a day amber, and then red. */
export const OPS_DAY_WARNING_MS = 30 * MINUTE;
export const OPS_DAY_BAD_MS = 60 * MINUTE;

/** How a day is coloured: by how long it had a problem, so a one-minute blip
 * does not read like an outage. Paused, asleep and unknown days rest; a day
 * with nothing recorded has no tone. */
export function opsDayTone(
  day: OpsDay,
): "good" | "warning" | "bad" | "rest" | null {
  if (!day.state) return null;
  if (day.problemMs > OPS_DAY_BAD_MS) return "bad";
  if (day.problemMs >= OPS_DAY_WARNING_MS) return "warning";
  if (day.paused || day.state === "asleep" || day.state === "unknown")
    return "rest";
  return "good";
}

export type OpsRunDay = {
  day: string;
  /** The day's median run, in milliseconds; null when none was timed. */
  ms: number | null;
  runs: number;
};

/** How long one entry's runs took, a day each. The median, so one stuck run
 * does not stand for the day. */
export function opsRunDays(
  runs: readonly OpsRunEvent[],
  subject: string,
  now: number,
  count: number,
): OpsRunDay[] {
  const byDay = new Map<string, number[]>();
  for (const { at, ms } of opsRuns(
    runs.filter((run) => run.subject === subject),
  )) {
    if (ms === null) continue;
    const day = dayKey(at);
    const times = byDay.get(day);
    if (times) times.push(ms);
    else byDay.set(day, [ms]);
  }
  return opsDayKeys(now, count).map((day) => {
    const times = (byDay.get(day) ?? []).sort((a, b) => a - b);
    const middle = times.length >> 1;
    return {
      day,
      runs: times.length,
      ms: !times.length
        ? null
        : times.length % 2
          ? times[middle]!
          : (times[middle - 1]! + times[middle]!) / 2,
    };
  });
}

/** Midnight in Eastern Time at the start of a day key. */
function opsDayStart(day: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  // Eastern Time is four or five hours behind UTC.
  return dayKey(utc + 4 * 3_600_000) === day
    ? utc + 4 * 3_600_000
    : utc + 5 * 3_600_000;
}

/**
 * One entry's last days. Its state is known from its first change held, back
 * through that change's `from`, to now; an entry that never changed has held
 * its current state since the events begin (`from`). Time before either is
 * not recorded.
 */
export function opsHistory(
  service: Pick<OpsServiceView, "id" | "status" | "missingStatus">,
  transitions: readonly OpsTransitionEvent[],
  from: string | null,
  now: number,
  count = OPS_STRIP_DAYS,
): OpsHistory {
  const keys = opsDayKeys(now, count);
  const changes = transitions
    .filter((event) => event.subject === service.id)
    .sort((a, b) => a.seq - b.seq);
  const spans: {
    start: number;
    end: number;
    state: OpsState;
    paused?: boolean;
  }[] = [];
  const begins = from ? Date.parse(from) : null;
  const first = changes[0];
  if (first?.from && begins !== null && begins < Date.parse(first.at))
    spans.push({ start: begins, end: Date.parse(first.at), state: first.from });
  changes.forEach((event, index) => {
    const next = changes[index + 1];
    spans.push({
      start: Date.parse(event.at),
      end: next ? Date.parse(next.at) : now,
      state: event.to,
      paused:
        pausedText(event.to, event.detail) ||
        // The snapshot can name a pause its event did not, but it never
        // excuses a fault that was recorded.
        (!next &&
          event.to === "degraded" &&
          !event.detail &&
          opsPaused(service)),
    });
  });
  if (!changes.length && begins !== null && !service.missingStatus)
    spans.push({
      start: begins,
      end: now,
      state: service.status.state,
      paused: opsPaused(service),
    });
  let recorded = 0;
  let problem = 0;
  const days = keys.map((day, index): OpsDay => {
    const start = opsDayStart(day);
    // Today runs to now: a day is 23 or 25 hours when the clocks change.
    const end = index + 1 < keys.length ? opsDayStart(keys[index + 1]!) : now;
    let state: OpsState | null = null;
    let problemMs = 0;
    let paused = false;
    for (const span of spans) {
      const held = Math.min(end, span.end) - Math.max(start, span.start);
      if (held <= 0) continue;
      state = worst(state, span.state);
      // Off on purpose is neither healthy nor a problem.
      if (span.paused) {
        paused = true;
        continue;
      }
      recorded += held;
      if (OPS_PROBLEM_STATES.includes(span.state)) problemMs += held;
    }
    problem += problemMs;
    return paused
      ? { day, state, problemMs, paused }
      : { day, state, problemMs };
  });
  // The snapshot is newer than the last change read.
  const today = days.at(-1);
  if (today && !service.missingStatus)
    today.state = worst(today.state, service.status.state);
  // Counted from the same spans, so a problem already under way when the
  // record begins is an incident too. Only an ok ends one.
  const windowStart = opsDayStart(keys[0]!);
  let incidents = 0;
  let counted = false;
  for (const span of spans) {
    if (span.state === "ok") counted = false;
    else if (
      !counted &&
      !span.paused &&
      span.end > windowStart &&
      OPS_PROBLEM_STATES.includes(span.state)
    ) {
      incidents += 1;
      counted = true;
    }
  }
  return {
    days,
    healthy: recorded > 0 ? 1 - problem / recorded : null,
    incidents,
  };
}

/** A share as a percentage that never rounds a fault up to 100. */
export function opsHealthyText(share: number): string {
  const percent = share * 100;
  if (percent >= 100) return "100%";
  if (percent >= 99.9) return "99.9%";
  return percent >= 99
    ? `${(Math.floor(percent * 10) / 10).toFixed(1)}%`
    : `${Math.floor(percent)}%`;
}

const pausedText = (state: OpsState, detail: string | null) =>
  state === "degraded" && Boolean(detail?.endsWith("paused by configuration"));

/** Off because the owner's configuration says so: System's own fixed text
 * for a paused stage. It is not healthy, and it is not a fault to chase. */
export function opsPaused(service: {
  status: Pick<OpsServiceView["status"], "state" | "detail">;
}): boolean {
  return pausedText(service.status.state, service.status.detail);
}

export type OpsMachine = {
  /** The device id its rows carry, such as "ap-mini". */
  host: string;
  /** The machine's own row, when System sends one. */
  machine: OpsServiceView | null;
  /** The checks that run on it: its drive, its network, its CI. */
  checks: OpsServiceView[];
};

/** Host rows grouped by the machine they describe, in catalog order. */
export function opsMachines(services: readonly OpsServiceView[]): OpsMachine[] {
  const machines = new Map<string, OpsMachine>();
  for (const service of services) {
    if (!opsIsHost(service)) continue;
    // A machine System added before admin knew it has its own card.
    const host =
      service.host === "other"
        ? service.id.replace(/^host\./, "")
        : service.host;
    const entry = machines.get(host) ?? { host, machine: null, checks: [] };
    if (service.id === `host.${host}`) entry.machine = service;
    else entry.checks.push(service);
    machines.set(host, entry);
  }
  return [...machines.values()];
}

/** What an entry needs from the owner, which is how Status groups it. */
export type OpsNeed = "attention" | "unproven" | "none" | "paused";

export function opsNeed(
  service: Pick<OpsServiceView, "status" | "missingStatus">,
): OpsNeed {
  if (opsPaused(service)) return "paused";
  if (opsUnverified(service) || service.status.state === "unknown")
    return "unproven";
  return OPS_PROBLEM_STATES.includes(service.status.state)
    ? "attention"
    : "none";
}

/** Every entry's strip at once, reading the changes a single time. */
export function opsHistories(
  services: readonly OpsServiceView[],
  transitions: readonly OpsTransitionEvent[],
  from: string | null,
  now: number,
  count = OPS_STRIP_DAYS,
): ReadonlyMap<string, OpsHistory> {
  const changes = new Map<string, OpsTransitionEvent[]>();
  for (const event of transitions) {
    const list = changes.get(event.subject);
    if (list) list.push(event);
    else changes.set(event.subject, [event]);
  }
  return new Map(
    services.map((service) => [
      service.id,
      opsHistory(service, changes.get(service.id) ?? [], from, now, count),
    ]),
  );
}

export type OpsDayCount = {
  day: string;
  /** Changes into a problem, and runs that failed. */
  problems: number;
  changes: number;
  runs: number;
  /** False before the first event held: nothing is known of that day. */
  recorded: boolean;
};

/** What happened on each of the last days, for Activity's chart. */
export function opsDayCounts(
  events: readonly OpsEvent[],
  now: number,
  count = OPS_STRIP_DAYS,
): OpsDayCount[] {
  const first = events.reduce<string | null>(
    (oldest, { at }) => (oldest === null || at < oldest ? at : oldest),
    null,
  );
  const from = first && dayKey(first);
  const days = new Map(
    opsDayKeys(now, count).map((day): [string, OpsDayCount] => [
      day,
      {
        day,
        problems: 0,
        changes: 0,
        runs: 0,
        recorded: from !== null && day >= from,
      },
    ]),
  );
  for (const event of events) {
    if (event.kind !== "transition" && event.kind !== "run") continue;
    const day = days.get(dayKey(event.at));
    if (!day) continue;
    if (event.kind === "run") {
      // One event can carry several runs, but only the last one's exit.
      day.runs += opsRunCount(event);
      if (event.exit) day.problems += 1;
    } else {
      day.changes += 1;
      // A problem that only changed its name is still the same problem.
      if (
        OPS_PROBLEM_STATES.includes(event.to) &&
        !(event.from && OPS_PROBLEM_STATES.includes(event.from))
      )
        day.problems += 1;
    }
  }
  return [...days.values()];
}

/** Whether a read went as it should. 401 only renews a credential, and 404 is
 * admin asking an older reader for something it does not have yet. */
export const opsReadFine = (status: number): boolean =>
  status < 400 || status === 401 || status === 404;

/** Whether one event is routine: a run or a read that worked, and a check that lost sight of an entry
 * and found it again without a problem on either side. A machine's own
 * changes are news. */
export function opsRoutine(event: OpsEvent): boolean {
  if (event.kind === "run") return !event.exit;
  if (event.kind === "access") return opsReadFine(event.status);
  if (event.kind === "transition")
    return (
      !event.subject.startsWith("host.ap-") &&
      !OPS_PROBLEM_STATES.includes(event.to) &&
      !(event.from && OPS_PROBLEM_STATES.includes(event.from))
    );
  return false;
}

/** An entry that changed this often in a day is one story, not a list. */
const DIGEST_MIN = 3;

/**
 * Activity's rows with each entry's changes, and its runs, on one day told
 * once: "OK to Degraded to OK, 34 changes" or "Exit 3, 6 runs", at the time
 * of the last one, with every event still inside the row. Fewer than three
 * stay as they are.
 */
export function opsDigest(rows: readonly OpsActivityRow[]): OpsActivityRow[] {
  const keyOf = (row: OpsActivityRow) =>
    row.latest.kind === "transition" || row.latest.kind === "run"
      ? `${row.day}:${row.latest.kind}:${row.latest.subject}`
      : null;
  const groups = new Map<string, OpsActivityRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return rows.flatMap((row): OpsActivityRow[] => {
    const key = keyOf(row);
    const group = key ? groups.get(key)! : [row];
    if (group.length < DIGEST_MIN) return [row];
    if (group[0] !== row) return [];
    const events = group.flatMap((item) => item.events);
    const latest = events[0]!;
    const earliest = events.at(-1)!;
    const merged = { ...row, events, earliest, count: events.length };
    if (latest.kind === "run")
      return [
        { ...merged, runs: group.reduce((sum, item) => sum + item.runs, 0) },
      ];
    if (latest.kind !== "transition" || earliest.kind !== "transition")
      return [row];
    const start = earliest.from;
    const returned = latest.to === start;
    // The worst state on the way; for a day that ended where it began, the
    // worst it reached away from there, so a recovery is never dropped.
    const reached = events.flatMap((event) =>
      event.kind === "transition" && !(returned && event.to === start)
        ? [event.to]
        : [],
    );
    const peak = reached.length ? reached.reduce(worse) : null;
    // Each time it left where it began and came back.
    const left = events.filter(
      (event) => event.kind === "transition" && event.from === start,
    ).length;
    return [
      {
        ...merged,
        via: peak === latest.to || peak === start ? null : peak,
        flaps: returned ? left : left - 1,
      },
    ];
  });
}

/** One problem told once: what it was, how long it held, and how it ended. */
export type OpsStory = {
  /** The worst state it reached. */
  worst: OpsState;
  /** Where it is now, or what it ended in. */
  state: OpsState;
  /** Still a problem as far as the events say. */
  open: boolean;
  /** Times it broke; more than one when it kept coming back that day. */
  times: number;
  /** Start of the last time. Null when it was already broken when first seen
   * or began before the events held. */
  since: string | null;
  /** When it ended. Null while open. */
  until: string | null;
  /** Problem time in all, null while open or when a start is unknown. */
  ms: number | null;
  /** The newest reason given while it was a problem. */
  reason: string | null;
};
export type OpsStoryRow = OpsActivityRow & { story: OpsStory };

type Episode = { since: string | null; events: OpsTransitionEvent[] };

/** A state is read a little after the run that caused it. */
const RUN_LEAD_MS = 15 * 60_000;

const isBroken = (state: OpsState | null) =>
  state !== null && OPS_PROBLEM_STATES.includes(state);

/**
 * Every problem in the events as one row with its fix inside, at the time of
 * its last change. An entry that broke and came back several times in one day
 * is one row too. The failed runs behind a problem fold into it. What is left
 * over is not in any row, so `used` says which events are.
 */
export function opsStories(events: readonly OpsEvent[]): {
  rows: OpsStoryRow[];
  used: ReadonlySet<number>;
} {
  const at = (event: OpsEvent) => Date.parse(event.at);
  const ordered = [...events].sort((a, b) => at(a) - at(b) || a.seq - b.seq);
  const episodes = new Map<string, Episode[]>();
  const seen = new Set<string>();
  for (const event of ordered) {
    if (event.kind !== "transition") continue;
    // The start was seen only if it left OK, or an earlier event is held
    // (the same rule as opsIncidentsBySubject).
    const startSeen =
      event.from === "ok" || (event.from !== null && seen.has(event.subject));
    seen.add(event.subject);
    const list = episodes.get(event.subject) ?? [];
    episodes.set(event.subject, list);
    const last = list.at(-1);
    // Going quiet ends nothing: only OK does, however much later it is seen.
    if (last && last.events.at(-1)!.to !== "ok") last.events.push(event);
    else if (isBroken(event.to) || isBroken(event.from))
      list.push({
        since: startSeen && !isBroken(event.from) ? event.at : null,
        events: [event],
      });
  }
  const runs = new Map<string, OpsRunEvent[]>();
  for (const event of ordered)
    if (event.kind === "run")
      runs.set(event.subject, [...(runs.get(event.subject) ?? []), event]);
  /** The failed runs while it was broken, and the one just before that broke
   * it. Any other failure is its own row. */
  const failedIn = ({ events: held }: Episode, subject: string) => {
    const all = runs.get(subject) ?? [];
    const from = at(held[0]!);
    const last = held.at(-1)!;
    const until = isBroken(last.to) ? Infinity : at(last);
    const cause = all.findLast((run) => at(run) < from);
    return all.filter(
      (run) =>
        Boolean(run.exit) &&
        ((at(run) >= from && at(run) <= until) ||
          (run === cause && from - at(run) <= RUN_LEAD_MS)),
    );
  };
  const used = new Set<number>();
  const rows: OpsStoryRow[] = [];
  for (const [subject, list] of episodes) {
    const days = new Map<string, Episode[]>();
    for (const episode of list) {
      const day = dayKey(episode.events.at(-1)!.at);
      days.set(day, [...(days.get(day) ?? []), episode]);
    }
    for (const [day, told] of days) {
      const changes = told.flatMap((episode) => episode.events);
      const latest = changes.at(-1)!;
      const open = isBroken(latest.to);
      const failed = told
        .flatMap((episode) => failedIn(episode, subject))
        // One run can be inside a problem and just before the next.
        .filter((run) => !used.has(run.seq) && used.add(run.seq));
      const all: OpsEvent[] = [...changes, ...failed].sort(
        (a, b) => at(b) - at(a) || b.seq - a.seq,
      );
      for (const event of all) used.add(event.seq);
      const states = changes.flatMap((event) =>
        [event.from, event.to].filter((state): state is OpsState =>
          isBroken(state),
        ),
      );
      // Nobody saw how it was while quiet, so that time is not counted.
      const known = told.every(
        ({ since, events: held }) =>
          since !== null && held.slice(0, -1).every(({ to }) => isBroken(to)),
      );
      rows.push({
        key: `story:${latest.seq}`,
        events: all,
        latest: all[0]!,
        earliest: all.at(-1)!,
        count: all.length,
        runs: 0,
        via: null,
        flaps: 0,
        day: dayKey(all[0]!.at),
        story: {
          worst: states.reduce(worse),
          state: latest.to,
          open,
          times: told.length,
          since: told.at(-1)!.since,
          until: open ? null : latest.at,
          ms:
            open || !known
              ? null
              : told.reduce(
                  (sum, { since, events: held }) =>
                    sum + at(held.at(-1)!) - Date.parse(since!),
                  0,
                ),
          reason:
            told
              .at(-1)!
              .events.findLast((event) => isBroken(event.to) && event.detail)
              ?.detail ?? null,
        },
      });
    }
  }
  return { rows: rows.sort((a, b) => at(b.latest) - at(a.latest)), used };
}

/** The stories that touched one day, told on that day: each row sits under it
 * at its last event there, while its words still say how the problem ended. */
export function opsStoriesOn(
  rows: readonly OpsStoryRow[],
  day: string,
): OpsStoryRow[] {
  return rows.flatMap((row) => {
    const latest = row.events.find((event) => dayKey(event.at) === day);
    return latest ? [{ ...row, day, latest }] : [];
  });
}
