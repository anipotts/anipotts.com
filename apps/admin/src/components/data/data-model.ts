/**
 * The reader's records and sources, parsed once into typed shapes, and the
 * one glyph map for record and card kinds. Everything a Data view shows
 * reads these; nothing downstream re-coerces reader JSON.
 */
import { dayKey } from "../workspace/format";
import {
  ArchiveIcon,
  BarbellIcon,
  BookOpenTextIcon,
  BrowserIcon,
  CalendarBlankIcon,
  ChatCircleSlashIcon,
  ChatCircleTextIcon,
  ChatsCircleIcon,
  CpuIcon,
  FileTextIcon,
  FolderSimpleIcon,
  GitCommitIcon,
  ForkKnifeIcon,
  GraphIcon,
  HandshakeIcon,
  HashIcon,
  HeartbeatIcon,
  IdentificationCardIcon,
  LightbulbIcon,
  MapPinIcon,
  MicrophoneIcon,
  NotePencilIcon,
  SealCheckIcon,
  SignpostIcon,
  UserFocusIcon,
  UserIcon,
  UsersThreeIcon,
  type Icon,
} from "@phosphor-icons/react";
import type { TileRef } from "../../lib/marks";
import { OPS_V1_BOUNDS } from "../../lib/ops-v1";
import { recordHost } from "../../lib/data-record";
import {
  parseConversation,
  recordName,
  type Conversation,
} from "../../lib/record-line";
import { recordNaming, type Naming } from "../../lib/naming";
import { sentenceCase } from "../../lib/sentence-case";
import {
  SOURCE_CONNECTORS,
  SOURCE_COLLECTIONS,
  SOURCE_STATUSES,
  SOURCE_TRANSPORTS,
} from "../../lib/generated/personal-context-source";

import { effectiveDate } from "../../lib/data-record";
export { effectiveDate };
export {
  SOURCE_CONNECTORS,
  SOURCE_COLLECTIONS,
  SOURCE_STATUSES,
  SOURCE_TRANSPORTS,
} from "../../lib/generated/personal-context-source";

type Item = Record<string, unknown>;

const text = (value: unknown): string | null =>
  typeof value === "string" && value !== ""
    ? value
    : typeof value === "number"
      ? String(value)
      : null;
/** A count, or null when it is missing or malformed: never a made-up 0. */
const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
const object = (value: unknown): Item | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Item)
    : null;

/** Record and card kinds, as a glyph and a name. One map for Records,
 * Knowledge and the overview; the reader's own kinds (System's adapters)
 * are listed so none reads as a raw token. */
const KINDS: Record<string, [Icon, string]> = {
  person: [UserIcon, "Person"],
  contact: [UserIcon, "Person"],
  project: [FolderSimpleIcon, "Project"],
  place: [MapPinIcon, "Place"],
  event: [CalendarBlankIcon, "Event"],
  moment: [CalendarBlankIcon, "Moment"],
  note: [NotePencilIcon, "Note"],
  decision: [SignpostIcon, "Decision"],
  concept: [LightbulbIcon, "Concept"],
  system: [CpuIcon, "System"],
  reference: [BookOpenTextIcon, "Reference"],
  health: [HeartbeatIcon, "Health"],
  assertion: [SealCheckIcon, "Fact"],
  connection: [GraphIcon, "Connection"],
  document: [FileTextIcon, "Document"],
  food_order: [ForkKnifeIcon, "Food order"],
  group_membership: [UsersThreeIcon, "Group chat"],
  handle_alias: [IdentificationCardIcon, "Contact alias"],
  handle_classification: [IdentificationCardIcon, "Contact label"],
  idea: [LightbulbIcon, "Idea"],
  life_event: [CalendarBlankIcon, "Life event"],
  moment_candidate: [CalendarBlankIcon, "Possible moment"],
  relationship_profile: [HandshakeIcon, "Relationship"],
  self_profile: [UserFocusIcon, "Self profile"],
  self_profile_document: [UserFocusIcon, "Self profile"],
  browsing_day: [BrowserIcon, "Browsing day"],
  conversation_message: [ChatsCircleIcon, "Conversation message"],
  health_day: [HeartbeatIcon, "Health day"],
  health_day_private: [HeartbeatIcon, "Private health day"],
  legacy_assertion: [ArchiveIcon, "Legacy assertion"],
  legacy_event: [ArchiveIcon, "Legacy event"],
  message: [ChatCircleTextIcon, "Message"],
  message_retracted: [ChatCircleSlashIcon, "Retracted message"],
  voice_memo: [MicrophoneIcon, "Voice memo"],
  work_day: [GitCommitIcon, "Work day"],
  workout: [BarbellIcon, "Workout"],
  topic: [HashIcon, "Topic"],
};

export function kindGlyph(kind: unknown): [Icon, string] {
  if (typeof kind === "string" && Object.hasOwn(KINDS, kind))
    return KINDS[kind]!;
  return [
    FileTextIcon,
    typeof kind === "string" && kind ? sentenceCase(kind) : "Record",
  ];
}

type DataRevision = {
  id: string;
  version: string | null;
  observedAt: string | null;
};

export type DataRecord = {
  id: string;
  revisionId: string | null;
  kind: string | null;
  title: string | null;
  /** The device it came from: System's optional `host`, when it names one
   * of the owner's devices. */
  host: string | null;
  /** The reader's match excerpt, on search results only. */
  excerpt: string | null;
  body: string | null;
  source: string | null;
  sourceUri: string | null;
  status: string;
  tier: string | null;
  observedAt: string | null;
  occurredAt: string | null;
  datePrecision: string | null;
  nextBodyOffset: number | null;
  historyLimit: number | null;
  origins: number;
  revisions: DataRevision[];
  assertion: Item | null;
  metadata: Item | null;
  /** Who a message is with; null for every other kind. */
  conversation: Conversation | null;
  /** Its words were taken out by `coverRecord`. */
  covered?: true;
  /** The reader's own object, for body paging. */
  raw: Item;
};

export function parseRecord(value: unknown): DataRecord | null {
  const item = object(value);
  const id = text(item?.record_id);
  if (!item || !id) return null;
  const revisions = Array.isArray(item.revisions)
    ? item.revisions.flatMap((entry): DataRevision[] => {
        const revision = object(entry);
        const revisionId = text(revision?.revision_id);
        return revision && revisionId
          ? [
              {
                id: revisionId,
                version: text(revision.source_version),
                observedAt: text(revision.observed_at),
              },
            ]
          : [];
      })
    : [];
  const next = item.next_body_offset;
  return {
    id,
    revisionId: text(item.revision_id),
    kind: text(item.kind),
    title: text(item.title),
    host: recordHost(item),
    excerpt: text(item.search_excerpt),
    body: text(item.body),
    source: text(item.source_id),
    sourceUri: text(object(item.provenance)?.source_uri),
    status: text(item.status) ?? "unknown",
    tier: text(item.tier),
    observedAt: text(item.observed_at),
    occurredAt: text(item.occurred_at),
    datePrecision: text(item.date_precision),
    nextBodyOffset:
      typeof next === "number" && Number.isSafeInteger(next) ? next : null,
    historyLimit:
      typeof item.history_limit === "number" ? item.history_limit : null,
    origins: Array.isArray(item.origins) ? item.origins.length : 0,
    revisions,
    assertion: object(item.assertion),
    metadata: object(item.metadata),
    conversation: parseConversation(item),
    raw: item,
  };
}

/**
 * A record as its row names it: the short title, the app tile (the browser
 * most of a browsing day came from, else its source's app) or, when the
 * source has no mark of its own, the glyph for its kind, and its device.
 */
export type RecordMark = Omit<Naming, "tile"> & {
  /** The kind's glyph, drawn when `tile` is null. */
  glyph: Icon;
  kindName: string;
  /** Null when neither the record nor its source has a mark. */
  tile: TileRef | null;
};

const MESSAGES = "messages";

export function recordMark(record: DataRecord, now?: number): RecordMark {
  // A listed conversation names no source; every one comes from Messages.
  const naming = recordNaming(
    record.source || !record.conversation
      ? record
      : { ...record, source: MESSAGES },
    now,
  );
  const [glyph, kindName] = kindGlyph(record.kind);
  const generic = naming.tile.id === null && naming.tile.kind === "source";
  return {
    ...naming,
    // "Untitled" reads as the record's own title when it has none.
    name: recordName(record) ?? (record.title ? naming.name : "Untitled"),
    tile: generic ? null : naming.tile,
    glyph,
    kindName,
  };
}

/** A record as it stands while "Hide private" is on: its kind, source and
 * time, and none of its own words. Every record is covered, whatever its tier:
 * a tier says who may read one, and an ordinary place or voice memo is still
 * private on a shared screen. */
export function coverRecord(record: DataRecord): DataRecord {
  const kind = kindGlyph(record.kind)[1]
    .toLowerCase()
    .replace(/^private /, "");
  return {
    ...record,
    title: `Private ${kind}, hidden`,
    covered: true,
    excerpt: null,
    body: null,
    sourceUri: null,
    nextBodyOffset: null,
    revisions: [],
    metadata: null,
    assertion: null,
    conversation: null,
    raw: {},
  };
}

/** System's source catalog vocabulary. Each optional field is read only
 * when its value is one of these; anything else reads as absent, so the
 * row falls back to what its id and counts say. */
export type SourceConnector = (typeof SOURCE_CONNECTORS)[number];
/** System's `collection` (system#236). Its fourth value, "unknown" (the
 * catalog entry names none), reads null here, as an older reader's absent
 * key does: nothing is derived from it. */
export type SourceCollection = (typeof SOURCE_COLLECTIONS)[number];
export type SourceStatus = (typeof SOURCE_STATUSES)[number];
/** A status as read: System's own word, `unknown` for a value outside
 * SOURCE_STATUSES, or null when the reader sent none (an older reader). */
export type SourceStatusRead = SourceStatus | "unknown";
export type SourceTransport = (typeof SOURCE_TRANSPORTS)[number];

export type DataSourceRow = {
  id: string;
  records: number | null;
  revisions: number | null;
  firstObservedAt: string | null;
  lastObservedAt: string | null;
  /** System's catalog fields (store.py SOURCE_METADATA_VIEW), each null
   * until served. Only the ones a view reads are kept. */
  displayName: string | null;
  connector: SourceConnector | null;
  host: string | null;
  collection: SourceCollection | null;
  /** System's status for the source (personal_context_data_v1 serves one
   * for every source since system#231). Null only from an older reader. */
  status: SourceStatusRead | null;
  /** The ops catalog id that collects it, joined to the ops snapshot. */
  job: string | null;
  /** How it arrives. Read only to credit Apple Health: a health source is
   * Apple's only when the phone pushes it. */
  transport: SourceTransport | null;
  discoveredCount: number | null;
  lastSuccessAt: string | null;
  /** When the newest acknowledged scan read the source, and what it brought.
   * An empty scan counts: it proves the collector ran. */
  lastSyncAt: string | null;
  lastSyncRecords: number | null;
  /** How often its job is due to scan it. */
  intervalSeconds: number | null;
  /** The span of the records it holds, details only. */
  heldFrom: string | null;
  heldTo: string | null;
  /** Field names System sent that this client does not know yet, sorted.
   * Never read; only named, as ops-v1's `unknown_fields` are. */
  unknownFields: string[];
};

/** The fields a source row reads. */
const SOURCE_FIELDS = [
  "source_id",
  "status",
  "first_observed_at",
  "last_observed_at",
  "record_count",
  "revision_count",
  "display_name",
  "connector",
  "host",
  "collection",
  "job",
  "transport",
  "discovered_count",
  "last_success_at",
  "last_sync_at",
  "last_sync_records",
  "interval_seconds",
  "held_from",
  "held_to",
];
/** Proposed catalog fields admin knows and deliberately leaves unread. */
const SOURCE_IGNORED_FIELDS = ["adapter", "excluded_count", "failed_count"];

/** Any other field's name, bounded, and `other` for a name not worth
 * printing, as ops-v1's `known` notes drift. */
function unknownSourceFields(item: Item): string[] {
  const drift = new Set<string>();
  for (const key of Object.keys(item)) {
    if (SOURCE_FIELDS.includes(key) || SOURCE_IGNORED_FIELDS.includes(key))
      continue;
    if (drift.size >= OPS_V1_BOUNDS.maxUnknownFields) break;
    drift.add(OPS_V1_BOUNDS.fieldName.test(key) ? key : "other");
  }
  return [...drift].sort();
}

/**
 * System's status. Absent or null (an older reader) reads null, "Status not
 * reported". Any other value outside SOURCE_STATUSES reads `unknown` for
 * this source alone: the reply is never rejected and the value is never
 * shown. This follows ops-v1, where a catalog entry with no readable state
 * is `unknown` and a host it does not know is `other`, rather than its
 * trigger rule, whose null would claim System said nothing.
 */
function sourceStatus(value: unknown): SourceStatusRead | null {
  if (value === undefined || value === null) return null;
  return oneOf(SOURCE_STATUSES, value) ?? "unknown";
}

const oneOf = <T extends string>(
  values: readonly T[],
  value: unknown,
): T | null =>
  typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as T)
    : null;
/** A short catalog word or label, bounded so nothing long reaches a row. */
const label = (value: unknown, max = 120): string | null =>
  typeof value === "string" && value.trim() && value.length <= max
    ? value.trim()
    : null;
const token = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)
    ? value
    : null;
const instant = (value: unknown): string | null =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? value
    : null;
const optionalCount = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;

/**
 * A /v1/data/sources row. The six fields System serves parse (`status` since
 * system#231); the catalog fields a view reads parse when present and valid
 * and are null otherwise. The proposed fields admin leaves unread (adapter,
 * held span start, counts of excluded or failed items) are ignored, and any
 * other field is never read, only named in `unknownFields`.
 */
export function parseSource(value: unknown): DataSourceRow | null {
  const item = object(value);
  const id = text(item?.source_id);
  if (!item || !id) return null;
  return {
    id,
    records: count(item.record_count),
    revisions: count(item.revision_count),
    firstObservedAt: text(item.first_observed_at),
    lastObservedAt: text(item.last_observed_at),
    displayName: label(item.display_name),
    connector: oneOf(SOURCE_CONNECTORS, item.connector),
    host: token(item.host),
    collection: oneOf(SOURCE_COLLECTIONS, item.collection),
    status: sourceStatus(item.status),
    job: token(item.job),
    transport: oneOf(SOURCE_TRANSPORTS, item.transport),
    discoveredCount: optionalCount(item.discovered_count),
    lastSuccessAt: instant(item.last_success_at),
    lastSyncAt: instant(item.last_sync_at),
    lastSyncRecords: optionalCount(item.last_sync_records),
    intervalSeconds: optionalCount(item.interval_seconds) || null,
    heldFrom: instant(item.held_from),
    heldTo: instant(item.held_to),
    unknownFields: unknownSourceFields(item),
  };
}

/** A ready page's items, parsed, with any unusable item left out. */
export function parseItems<T>(
  data: Item,
  parse: (value: unknown) => T | null,
): T[] {
  return Array.isArray(data.items)
    ? data.items.flatMap((value) => {
        const parsed = parse(value);
        return parsed ? [parsed] : [];
      })
    : [];
}

/** The day a record's row sits under: its own calendar day, a coarser date
 * in words, or none. */
export function recordDay(record: DataRecord, now = Date.now()): string {
  if (!record.occurredAt || record.datePrecision === "unknown")
    return "undated";
  if (record.datePrecision === "year" || record.datePrecision === "month")
    return `partial:${effectiveDate(record.occurredAt, record.datePrecision)}`;
  if (record.datePrecision !== "day")
    return dayKey(record.occurredAt) || "undated";
  // Some sources date a day in UTC, which is tomorrow during an Eastern
  // evening. Nothing has happened tomorrow, so it sits under today.
  const day = record.occurredAt.slice(0, 10);
  const today = dayKey(now);
  return day > today ? today : day;
}

/** One listed row: a record, or a conversation (a day of it, or all of it)
 * led by its newest message. `members` holds every record the row stands for. */
export type RecordRow = DataRecord & {
  members: readonly string[];
  /** How many messages it holds, when the reader counted them. */
  count?: number;
};

/** A conversation from the reader's list, as a row led by its newest message.
 * That message comes in the short form a conversation is read in. */
export function parseConversationRow(value: unknown): RecordRow | null {
  const { latest, messages, ...conversation } = object(value) ?? {};
  const line = object(latest);
  if (!line) return null;
  const record = parseRecord({
    ...line,
    status: text(line.status) ?? "observed",
    date_precision: text(line.date_precision) ?? "second",
    ...(conversation.covered
      ? {}
      : {
          conversation,
          metadata: {
            direction: line.direction,
            attachments: Array(
              Math.min(count(line.attachments) ?? 0, 100),
            ).fill({}),
          },
        }),
  });
  return (
    record && {
      ...record,
      members: [record.id],
      count: count(messages) ?? undefined,
    }
  );
}

/** Conversations in the reader's order, with texts to ani's own number last. */
export function selfLast(rows: readonly RecordRow[]): RecordRow[] {
  return [
    ...rows.filter((row) => !row.conversation?.self),
    ...rows.filter((row) => row.conversation?.self),
  ];
}

/** A day's messages with one person are one row, so a chat does not bury
 * the rest of the day. The list's own order stays. Only a reader that serves
 * conversations folds them: on an older one the row opens a single message,
 * and the others would be out of reach. `by` "person" folds a conversation
 * across days. Texts to ani's own number, mostly from ani's Macs, close
 * their day instead of sitting among real conversations. */
export function foldConversations(
  records: readonly DataRecord[],
  by: "day" | "person" = "day",
): RecordRow[] {
  const rows: Array<DataRecord & { members: string[] }> = [];
  const open = new Map<string, (typeof rows)[number]>();
  for (const record of records) {
    const key =
      record.conversation && object(record.raw.conversation)
        ? `${by === "day" ? recordDay(record) : ""}|${record.conversation.id}`
        : null;
    const row = key ? open.get(key) : undefined;
    if (row) {
      row.members.push(record.id);
      continue;
    }
    const next = { ...record, members: [record.id] };
    if (key) open.set(key, next);
    rows.push(next);
  }
  if (!rows.some((row) => row.conversation?.self)) return rows;
  const groups = new Map<string, RecordRow[]>();
  for (const row of rows) {
    const day = by === "day" ? recordDay(row) : "";
    const group = groups.get(day);
    if (group) group.push(row);
    else groups.set(day, [row]);
  }
  return [...groups.values()].flatMap((group) => [
    ...group.filter((row) => !row.conversation?.self),
    ...group.filter((row) => row.conversation?.self),
  ]);
}
