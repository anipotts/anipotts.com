/**
 * Sources by connector. Each reader source row resolves a connector family,
 * a device, a lifecycle and a state; rows of one family in one lifecycle
 * fold into one row with their accounts nested (Gmail x3, Contacts x3).
 *
 * System's catalog fields (`display_name`, `connector`, `host`,
 * `collection`, `status`, `job`, `last_success_at`, `held_to`) decide when
 * present. The reader serves `status` for every source (system#231); the
 * rest are not served yet, so the id's words stand in for the connector and
 * the device. System's status comes first and decides the group (see
 * SourceGroup); a count never decides one. Only a reply with neither
 * `collection` nor `status` (an older reader) falls back to the counts,
 * where a source with nothing recorded is discovery inventory and one with
 * records is only "Status not reported", never Connected or Live. A status
 * outside System's vocabulary is Unjudged, under Needs attention. An
 * excluded source sits in its own group near the bottom, whatever its
 * counts say.
 *
 * A source on a schedule is judged by its own evidence: `last_sync_at`, when
 * the store last took in one of its scans, against `interval_seconds`, how
 * often one is due (syncState). An empty scan counts, so a quiet source is
 * not a broken one. Without both, the rules below stand in.
 *
 * Nothing here guesses a schedule. Without sync evidence only `current` is
 * Live. A source that names an ops job mirrors it (`job`, joined to the ops
 * snapshot): an ok job with a current status is Live, and stale, failing,
 * degraded and asleep read as themselves. A job the snapshot does not list,
 * an unknown one, or no current snapshot reads a neutral Unjudged, and so
 * does an ok job under any other status. A current source that names no job
 * has only System's word, and is Live. A multi-app pass (SYNC_JOBS: pro.pc-send) never
 * judges a source, in any state: its receipt proves a pass finished, not that
 * this source's data arrived (Messages held nothing past May 2024 under a
 * green pass, S-3), so its sources read Unjudged until System serves a
 * per-source arrival (XA-12). `held_to` is only the newest record, never a
 * staleness signal.
 *
 * Times: `last_sync_at`, else `last_success_at`, is the sync time ("Last sync");
 * `last_observed_at` is when the newest record was observed ("Last seen"),
 * never a sync.
 */
import { brandMark } from "@anipotts/brand/marks";
import type { TileRef } from "../../lib/marks";
import {
  caseWords,
  hostDevice,
  idDevice,
  isDeviceWord,
  keyLabel,
  SYNC_JOBS,
  sourceNaming,
  withoutOwner,
} from "../../lib/naming";
import {
  SOURCE_CONNECTORS,
  type DataSourceRow,
  type SourceConnector,
} from "./data-model";

export const CONNECTOR_LABELS: Record<SourceConnector, string> = {
  browsing: "Browsing",
  messages: "Messages",
  contacts: "Contacts",
  mail: "Mail",
  calendar: "Calendar",
  notes: "Notes",
  media: "Media",
  agent_transcripts: "Agent transcripts",
  code: "Code",
  health: "Health",
  legacy_vaults: "Legacy vaults",
  other: "Other",
};

/** Words in a source id that name its connector, in the order they are
 * tried: "brain-pro-vault" is a legacy vault, "meeting-notes" notes. */
const CONNECTOR_WORDS: ReadonlyArray<[SourceConnector, readonly string[]]> = [
  ["health", ["health"]],
  ["browsing", ["browsing", "browser", "chrome", "safari", "atlas"]],
  ["mail", ["gmail", "mail", "email"]],
  ["calendar", ["calendar"]],
  ["messages", ["messages", "message", "imessage", "sms", "whatsapp"]],
  ["contacts", ["contacts", "contact", "connection"]],
  ["agent_transcripts", ["claude", "codex", "chatgpt", "transcripts"]],
  [
    "legacy_vaults",
    ["vault", "vaults", "legacy", "brain", "rudy", "silver", "outboxes"],
  ],
  ["notes", ["notes", "note", "ideas", "meeting", "obsidian", "granola"]],
  ["media", ["photos", "photo", "voice", "memos", "spotify"]],
  ["code", ["github", "git"]],
];

const words = (id: string) =>
  withoutOwner(id.toLowerCase())
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The connector family from System, else from the id's words. */
export function sourceConnector(source: DataSourceRow): SourceConnector {
  if (source.connector) return source.connector;
  const found = new Set(words(source.id));
  for (const [connector, names] of CONNECTOR_WORDS)
    if (names.some((name) => found.has(name))) return connector;
  return "other";
}

/** The device from System's `host`, else a device word in the id. */
export function sourceHost(source: DataSourceRow): string | null {
  if (source.host) return hostDevice(source.host) ? source.host : null;
  return idDevice(source.id);
}

/** Groups, in the order they show. With a status from System (every source
 * since system#231) the group follows the status: Live holds only current
 * sources judged live, Needs attention holds failed, unavailable, stale and
 * degraded ones and any status admin cannot read, and Paused holds what
 * System stopped on purpose. `collection` still splits Imported once from
 * the rest, but only for a status that agrees (current or partial).
 * `connected` holds the enrolled rest (partial, pending). `unreported` is
 * an older reader's source with records and no status. `excluded` holds
 * what System withdrew: it sits after the others, just above the folded
 * discovered group. */
export type SourceGroup =
  | "attention"
  | "live"
  | "connected"
  | "imported"
  | "paused"
  | "unreported"
  | "excluded"
  | "discovered";
export const SOURCE_GROUPS: Record<SourceGroup, string> = {
  attention: "Needs attention",
  live: "Syncing",
  connected: "Connected",
  imported: "Imported once",
  paused: "Paused",
  unreported: "Status not reported",
  excluded: "Excluded",
  discovered: "Discovered, not connected",
};
export const DISCOVERED_GROUP = SOURCE_GROUPS.discovered;

/** An older reader's group, from `collection` and, with no word from
 * System at all, the counts, which then say only that nothing was
 * recorded. An enrolled source that is empty keeps its own lifecycle. */
function legacyGroup(source: DataSourceRow): SourceGroup {
  if (source.collection === "live") return "live";
  if (source.collection === "one_shot") return "imported";
  if (source.collection === "discovered") return "discovered";
  if (source.collection === null)
    return source.records === 0 && source.revisions === 0
      ? "discovered"
      : "unreported";
  return "connected";
}

/** A family's count, unknown when any account's is. */
const total = (counts: readonly (number | null)[]): number | null =>
  counts.reduce<number | null>(
    (sum, value) => (sum === null || value === null ? null : sum + value),
    0,
  );

/** States that put a served source under Needs attention. */
const ATTENTION: readonly SourceState[] = [
  "stopped",
  "failed",
  "unavailable",
  "stale",
  "degraded",
];

export function sourceGroup(
  source: DataSourceRow,
  jobs: SourceJobs | null = null,
  now: number = Date.now(),
): SourceGroup {
  const status = source.status;
  if (status === null) return legacyGroup(source);
  if (status === "excluded") return "excluded";
  const state = sourceState(source, jobs, now);
  if (state === "discovered" || isDiscovered(source)) return "discovered";
  // A status admin cannot read is System's word all the same: no count
  // stands in for it, and it asks to be looked at.
  if (status === "unknown" || ATTENTION.includes(state)) return "attention";
  if (state === "paused") return "paused";
  if (state === "live") return "live";
  if (state === "imported") return "imported";
  return "connected";
}

/** Found but never connected, on System's word. */
const isDiscovered = (source: DataSourceRow) =>
  source.collection === "discovered" || source.status === "discovered";

/** Groups whose rows hold nothing to open or count: an excluded source's
 * records are withdrawn, a discovered one never had any. */
export function holdsRecords(group: SourceGroup): boolean {
  return group !== "excluded" && group !== "discovered";
}

/**
 * A source's state, most severe first. `live` and `connected` and
 * `imported` and `discovered` are the ordinary states of their groups and
 * show as a quiet mark; the rest show as chips.
 */
export const SOURCE_STATES = [
  "failed",
  "stopped",
  "stale",
  "degraded",
  "unavailable",
  "paused",
  "pending",
  "asleep",
  "excluded",
  "unjudged",
  "partial",
  "live",
  "manual",
  "connected",
  "imported",
  "unreported",
  "discovered",
] as const;
export type SourceState = (typeof SOURCE_STATES)[number];

/** When System last recorded the source syncing. The newest record's
 * observation is not a sync (lastSeen). */
export function lastSync(source: DataSourceRow): string | null {
  return source.lastSyncAt ?? source.lastSuccessAt;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A source due this rarely is an archive that is read by hand. */
const ARCHIVE_INTERVAL = 30 * DAY;

/**
 * A scheduled source by its own evidence: up to date, late, or not heard from
 * in so long that it has stopped. A laptop sleeps and a job can miss a turn,
 * so late starts at three missed syncs and three hours, and stopped at seven
 * and three days. Null when System gives no schedule or no sync to judge.
 */
function syncState(source: DataSourceRow, now: number): SourceState | null {
  if (source.collection !== "live" || !source.intervalSeconds) return null;
  const interval = source.intervalSeconds * 1000;
  if (interval >= ARCHIVE_INTERVAL) return "imported";
  const at = Date.parse(lastSync(source) ?? "");
  if (!Number.isFinite(at)) return null;
  const age = now - at;
  if (age <= Math.max(3 * interval, 3 * HOUR)) return "live";
  return age <= Math.max(7 * interval, 3 * DAY) ? "stale" : "stopped";
}

/** When System observed the source's newest record: "Last seen", never a
 * sync. An exclusion marker no longer moves it (system#231, S-20), but an
 * excluded source's records are withdrawn, so excluded rows show none. It
 * can sit a moment before `first_observed_at` (ani-health's does, by 0.14s);
 * nothing here compares the two. */
export function lastSeen(source: DataSourceRow): string | null {
  return source.lastObservedAt;
}

/** The ops job that collects a source, as the snapshot reports it. */
export type SourceJob = {
  /** The job's own state from System ("ok", "stale", "failing", ...). */
  state: string;
};
export type SourceJobs = ReadonlyMap<string, SourceJob>;

/** System's own word, where no job says otherwise: current is Live,
 * pending and partial read as themselves, anything else is Unjudged. */
function settled(source: DataSourceRow): SourceState {
  switch (source.status) {
    case "current":
      return "live";
    case "pending":
      return "pending";
    case "partial":
      return "partial";
    default:
      return "unjudged";
  }
}

/** A live or current source mirrors its job's own state. Live needs
 * System's `current` too: an ok job under any other status reads as that
 * status (Pending, Partial) or Unjudged. A current source that names no job
 * is Live on System's word, once System also says it is collected live
 * (sourceState). A named job that cannot be joined (no snapshot, a job the
 * snapshot does not list, or an unknown state) is Unjudged, and so is a
 * source collected by a multi-app pass (SYNC_JOBS), whose state says
 * nothing about one source. */
function liveState(
  source: DataSourceRow,
  jobs: SourceJobs | null,
): SourceState {
  if (source.job && SYNC_JOBS.includes(source.job)) return "unjudged";
  if (!source.job) return settled(source);
  const job = jobs?.get(source.job);
  switch (job?.state) {
    case "ok":
      return settled(source);
    case "stale":
      return "stale";
    case "failing":
      return "failed";
    case "degraded":
      return "degraded";
    case "asleep":
      return "asleep";
    default:
      return "unjudged";
  }
}

/** An older reader's state, from its group as before. */
function legacyState(
  source: DataSourceRow,
  jobs: SourceJobs | null,
): SourceState {
  const group = legacyGroup(source);
  if (group === "discovered") return "discovered";
  if (group === "live") return liveState(source, jobs);
  if (group === "unreported") return "unreported";
  return group === "imported" ? "imported" : "connected";
}

export function sourceState(
  source: DataSourceRow,
  jobs: SourceJobs | null = null,
  now: number = Date.now(),
): SourceState {
  const status = source.status;
  if (status === null) return legacyState(source, jobs);
  if (status === "excluded") return "excluded";
  if (status === "failed") return "failed";
  if (status === "paused") return "paused";
  if (status === "unknown") return "unjudged";
  if (isDiscovered(source))
    return status === "unavailable" ? "unavailable" : "discovered";
  if (status === "unavailable") return "unavailable";
  const synced = syncState(source, now);
  if (synced) return synced;
  // An import that ran once is done: "partial" is only the store's default
  // for a catalog entry that names no status.
  if (
    source.collection === "one_shot" &&
    (status === "current" || status === "partial")
  )
    return "imported";
  const state =
    source.collection === "live" || status === "current"
      ? liveState(source, jobs)
      : settled(source);
  if (state !== "live") return state;
  // Live also needs System to say the source is collected on a schedule. A
  // current source without one is written to by hand, or Unjudged, since a
  // recent observation proves nothing.
  if (source.collection === "live") return "live";
  return source.transport === "manual" ? "manual" : "unjudged";
}

export function worstState(states: readonly SourceState[]): SourceState {
  let worst: SourceState = "discovered";
  for (const state of states)
    if (SOURCE_STATES.indexOf(state) < SOURCE_STATES.indexOf(worst))
      worst = state;
  return worst;
}

/** One reader source, resolved. */
export type SourceEntry = {
  source: DataSourceRow;
  connector: SourceConnector;
  group: SourceGroup;
  name: string;
  tile: TileRef;
  /** The device id (ap-pro, ap-mini), when one resolves. */
  device: string | null;
  tooltip: string;
};

export function sourceEntry(
  source: DataSourceRow,
  jobs: SourceJobs | null = null,
  now?: number,
): SourceEntry {
  const naming = sourceNaming({
    id: source.id,
    host: sourceHost(source),
    displayName: source.displayName,
    connector: source.connector,
    transport: source.transport,
  });
  return {
    source,
    connector: sourceConnector(source),
    group: sourceGroup(source, jobs, now),
    name: naming.name,
    tile: naming.tile,
    device: naming.device?.id ?? null,
    tooltip: source.id,
  };
}

/** Source names by id, from the catalog, for pages that name a record's
 * source (Records, the overview, the record panel), so a source reads the
 * same there as on Sources. */
export type SourceNames = ReadonlyMap<
  string,
  { name: string; tile: TileRef; device: string | null }
>;
export function sourceNames(sources: readonly DataSourceRow[]): SourceNames {
  return new Map(
    sources.map((source) => {
      const entry = sourceEntry(source);
      return [
        source.id,
        { name: entry.name, tile: entry.tile, device: entry.device },
      ];
    }),
  );
}

/** A nested account's label inside its family row: what tells it apart
 * from its siblings. The family's words go ("gmail-nyu" under Gmail is
 * "NYU"), and an account that differs only by device reads as the device. */
export function accountName(
  entry: SourceEntry,
  family: { label: string; tile: TileRef | null },
): string {
  if (entry.source.displayName) return entry.source.displayName;
  const drop = new Set([
    ...words(family.label),
    ...words(CONNECTOR_LABELS[entry.connector]),
    ...(family.tile?.id
      ? [
          family.tile.id,
          ...(brandMark(family.tile.id)?.aliases ?? []),
          ...words(brandMark(family.tile.id)?.label ?? ""),
        ]
      : []),
  ]);
  const rest = words(entry.source.id).filter(
    (word) => !drop.has(word) && !isDeviceWord(word),
  );
  if (!rest.length)
    return entry.device
      ? (brandMark(entry.device)?.label ?? entry.name)
      : entry.name;
  return caseWords(keyLabel(rest.join(" ")));
}

/** Accounts that read the same under one family ("Codex" on two Macs) take
 * their device's name too, so every nested row names itself. */
function distinctNames(rows: SourceRow[]): SourceRow[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
  return rows.map((row) =>
    (counts.get(row.name) ?? 0) > 1 && row.device
      ? {
          ...row,
          name: `${row.name} on ${brandMark(row.device)?.label ?? row.device}`,
        }
      : row,
  );
}

/** One table row: a source on its own, a family that folds several, or an
 * account nested under an open family. */
export type SourceRow = {
  /** Unique in the table. */
  key: string;
  kind: "source" | "family" | "account";
  group: SourceGroup;
  connector: SourceConnector;
  name: string;
  /** The shared app tile; null for a family of different apps, which
   * shows its connector's glyph. */
  tile: TileRef | null;
  device: string | null;
  tooltip: string;
  state: SourceState;
  /** System's own `last_success_at` for the source. */
  lastSync: string | null;
  /** When the newest record was observed. */
  lastSeen: string | null;
  /** The span of the records it holds. Details only, never a staleness
   * signal. */
  oldest: string | null;
  newest: string | null;
  /** The reader's own row, for the panel; null for a family. */
  source: DataSourceRow | null;
  /** Null when System's count could not be read. */
  records: number | null;
  revisions: number | null;
  /** Items System found but has not recorded. */
  discovered: number | null;
  /** The reader source id a row opens Records for; families open none, and
   * nor does an excluded source, whose records System withdrew. */
  sourceId: string | null;
  /** A family's accounts, by the names they read under it. */
  accounts: SourceRow[];
};

const same = <T>(values: T[]): T | null =>
  values.length && values.every((value) => value === values[0])
    ? values[0]!
    : null;

const furthest =
  (sign: 1 | -1) =>
  (values: Array<string | null>): string | null =>
    values.reduce<string | null>((best, value) => {
      const at = Date.parse(value ?? "");
      if (!Number.isFinite(at)) return best;
      return !best || sign * (at - Date.parse(best)) > 0 ? value : best;
    }, null);
const newest = furthest(1);
const oldest = furthest(-1);

function sourceRow(
  entry: SourceEntry,
  jobs: SourceJobs | null,
  kind: "source" | "account",
  now: number,
  name = entry.name,
): SourceRow {
  const { source } = entry;
  const holds = holdsRecords(entry.group);
  return {
    key: `${kind}:${source.id}`,
    kind,
    group: entry.group,
    connector: entry.connector,
    name,
    tile: entry.tile,
    device: entry.device,
    tooltip: entry.tooltip,
    state: sourceState(source, jobs, now),
    lastSync: holds ? lastSync(source) : null,
    lastSeen: holds ? lastSeen(source) : null,
    oldest: holds ? source.heldFrom : null,
    newest: holds ? source.heldTo : null,
    source,
    records: source.records,
    revisions: source.revisions,
    discovered: source.discoveredCount,
    sourceId: holds || entry.group === "discovered" ? source.id : null,
    accounts: [],
  };
}

/** How often a source is due: "Every 15 minutes", "Every day". Null without
 * a schedule. */
export function intervalText(source: DataSourceRow | null): string | null {
  const seconds = source?.intervalSeconds;
  if (!seconds || seconds * 1000 >= ARCHIVE_INTERVAL) return null;
  const units: Array<[size: number, one: string]> = [
    [86_400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  const [size, one] = units.find(([size]) => seconds % size === 0) ?? [
    1,
    "second",
  ];
  const count = seconds / size;
  return count === 1 ? `Every ${one}` : `Every ${count} ${one}s`;
}

const MONTH = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** The months its records cover: "Jan 2019 to Sep 2026". */
export function spanText(row: {
  oldest: string | null;
  newest: string | null;
}): string | null {
  const [from, to] = [row.oldest, row.newest].map((value) => {
    const at = Date.parse(value ?? "");
    return Number.isFinite(at) ? MONTH.format(at) : null;
  });
  if (!from || !to) return null;
  return from === to ? from : `${from} to ${to}`;
}

const GROUP_ORDER = Object.keys(SOURCE_GROUPS) as SourceGroup[];
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "en");

/**
 * The table's rows: grouped in SOURCE_GROUPS order (Needs attention, Syncing,
 * Connected, Imported once, Paused, Status not reported, Excluded, then
 * Discovered), one row per connector family in each,
 * families in connector order. Sources of the Other family never fold: they are
 * different things, not accounts of one connector.
 */
export function sourceRows(
  sources: readonly DataSourceRow[],
  jobs: SourceJobs | null = null,
  now: number = Date.now(),
): SourceRow[] {
  const buckets = new Map<string, SourceEntry[]>();
  for (const source of sources) {
    const entry = sourceEntry(source, jobs, now);
    const key =
      entry.connector === "other"
        ? `${entry.group}:other:${source.id}`
        : `${entry.group}:${entry.connector}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(entry);
    else buckets.set(key, [entry]);
  }
  const rows: SourceRow[] = [];
  for (const [key, entries] of buckets) {
    if (entries.length === 1) {
      rows.push(sourceRow(entries[0]!, jobs, "source", now));
      continue;
    }
    const [first] = entries as [SourceEntry];
    const shared = same(entries.map((entry) => entry.tile.id));
    const tile = shared ? first.tile : null;
    const label =
      (shared && brandMark(shared)?.label) || CONNECTOR_LABELS[first.connector];
    const accounts = distinctNames(
      entries.map((entry) =>
        sourceRow(
          entry,
          jobs,
          "account",
          now,
          accountName(entry, { label, tile }),
        ),
      ),
    ).sort(byName);
    const discovered = entries.map((entry) => entry.source.discoveredCount);
    rows.push({
      key: `family:${key}`,
      kind: "family",
      group: first.group,
      connector: first.connector,
      name: label,
      tile,
      device: same(entries.map((entry) => entry.device)),
      tooltip: entries.map((entry) => entry.source.id).join(", "),
      state: worstState(accounts.map((row) => row.state)),
      lastSync: newest(accounts.map((row) => row.lastSync)),
      lastSeen: newest(accounts.map((row) => row.lastSeen)),
      oldest: oldest(accounts.map((row) => row.oldest)),
      newest: newest(accounts.map((row) => row.newest)),
      source: null,
      records: total(accounts.map((row) => row.records)),
      revisions: total(accounts.map((row) => row.revisions)),
      discovered: discovered.some((value) => value !== null)
        ? discovered.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        : null,
      sourceId: null,
      accounts,
    });
  }
  const connectorOrder = (connector: SourceConnector) =>
    SOURCE_CONNECTORS.indexOf(connector);
  return rows.sort(
    (a, b) =>
      GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
      connectorOrder(a.connector) - connectorOrder(b.connector) ||
      byName(a, b),
  );
}
