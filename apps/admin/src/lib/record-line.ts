/**
 * What a record says in a list: a name where its saved title says nothing
 * ("Received message" on every message) and one line of its content. Each
 * kind reads its own metadata as System's adapters write it; a kind with no
 * line of its own falls back to the first words of its body. Pure.
 */
import { keyLabel, withoutOwner } from "./naming";

type Item = Record<string, unknown>;
type LineRecord = {
  kind: string | null;
  title: string | null;
  body: string | null;
  metadata: Item | null;
  assertion: Item | null;
  conversation: Conversation | null;
};

/** Who a message is with. `name` is null when no contact holds the handle. */
export type Conversation = {
  id: string;
  name: string | null;
  handle: string | null;
  group: boolean;
  /** Ani's own number: what ani's Macs text them, and notes to self. */
  self?: boolean;
  /** Who wrote in a group, latest first, and how many did. */
  people?: readonly string[];
  peopleTotal?: number;
};

const MAX_LINE = 240;
const object = (value: unknown): Item | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Item)
    : null;
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const counted = (value: number | null, one: string, many = `${one}s`) =>
  value ? `${value.toLocaleString("en-US")} ${value === 1 ? one : many}` : null;
const joined = (parts: Array<string | null | undefined>, by = ", ") =>
  parts.filter(Boolean).join(by) || null;

/** One line of plain text, bounded, with no list or heading marks. */
function oneLine(value: string | null): string | null {
  if (!value) return null;
  const line = value
    .slice(0, MAX_LINE * 4)
    .replace(/^\s*(?:#{1,6}|[-*+•]|\d+[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return line ? line.slice(0, MAX_LINE) : null;
}

/** An address as people read one: a North American number in its own
 * grouping, anything else as written. */
export function handleText(handle: string | null): string | null {
  const match = /^\+?1?[\s.-]?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})$/.exec(
    handle ?? "",
  );
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : text(handle);
}

/** The people a listed group names, by contact name or else by address. */
function groupPeople(served: Item): Pick<Conversation, "people"> & {
  peopleTotal?: number;
} {
  const people = list(served.people).flatMap((entry) => {
    const person = object(entry);
    return text(person?.name) ?? handleText(text(person?.handle)) ?? [];
  });
  return people.length
    ? {
        people,
        peopleTotal: Math.max(number(served.people_total) ?? 0, people.length),
      }
    : {};
}

/** The reader's `conversation`, else what an older reader's own metadata
 * says: the same thread and handle, with no name. */
export function parseConversation(item: Item): Conversation | null {
  if (item.kind !== "message" && item.kind !== "message_retracted") return null;
  const served = object(item.conversation);
  const id = text(served?.id);
  if (served && id)
    return {
      id,
      name: text(served.name),
      handle: text(served.handle),
      group: served.group === true,
      ...(served.self === true ? { self: true } : {}),
      ...groupPeople(served),
    };
  const metadata = object(item.metadata);
  const chat = text(metadata?.chat_guid);
  if (!metadata || !chat) return null;
  const [, type, handle] = chat.split(";");
  return {
    id: chat,
    name: null,
    handle:
      text(metadata.sender_handle) ?? (type === "-" ? text(handle) : null),
    group: type === "+",
  };
}

/** A conversation as its rows and its panel name it. */
export function conversationName({
  name,
  handle,
  group,
  self,
  people,
  peopleTotal = 0,
}: Conversation) {
  if (self) return "Texts to yourself";
  if (group && people?.length) {
    const named = people.slice(0, 2);
    const rest = peopleTotal - named.length;
    return rest > 0
      ? `${named.join(", ")} and ${rest} ${rest === 1 ? "other" : "others"}`
      : named.join(" and ");
  }
  return (
    name ?? handleText(handle) ?? (group ? "Group chat" : "Unknown sender")
  );
}

/** What a message says, or what it carried when it holds no words. */
export function messageText(message: {
  body: string | null;
  retracted?: boolean;
  attachments?: number;
}): string {
  if (message.retracted) return "Unsent message";
  // Messages marks each attachment's place in the text with U+FFFC.
  const words = oneLine(message.body?.replace(/\uFFFC/g, " ") ?? null);
  return (
    words ?? counted(message.attachments ?? 0, "attachment") ?? "No text saved"
  );
}

/** The name a row leads with, where the saved title is a shared label. */
export function recordName(record: LineRecord): string | null {
  const meta = record.metadata ?? {};
  switch (record.kind) {
    case "message":
    case "message_retracted":
      return record.conversation && conversationName(record.conversation);
    case "handle_classification":
    case "handle_alias":
      return text(meta.display_name) ?? handleText(text(meta.handle));
    case "group_membership":
      return text(meta.group_name) ?? handleText(text(meta.handle));
    case "connection": {
      const source = text(meta.source_label);
      const target = text(meta.target_label);
      return source && target ? `${source} and ${target}` : null;
    }
    case "moment_candidate":
      return text(meta.contact);
    case "relationship_profile":
      return text(meta.contact_name);
    case "food_order":
      return text(meta.restaurant);
    default:
      return null;
  }
}

/** An assertion's value in words. */
function valueLine(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return oneLine(value);
  if (Array.isArray(value)) return joined(value.map(valueLine));
  return joined(
    Object.entries(value as Item).map(([key, entry]) => {
      const words = valueLine(entry);
      return words && `${keyLabel(key)}: ${words}`;
    }),
  );
}

/** A body as one line; a JSON body reads as its values. */
function bodyLine(body: string | null): string | null {
  const trimmed = body?.trim();
  if (!trimmed) return null;
  if (/^[[{"]/.test(trimmed))
    try {
      return oneLine(valueLine(JSON.parse(trimmed)));
    } catch {
      // Cut short or not JSON: read it as text.
    }
  return oneLine(trimmed);
}

const names = (values: unknown[], key: string) =>
  values.map((entry) => text(object(entry)?.[key]) ?? text(entry));

function kindLine(record: LineRecord): string | null {
  const meta = record.metadata ?? {};
  switch (record.kind) {
    case "message":
    case "message_retracted": {
      const words = messageText({
        body: record.body,
        retracted:
          record.kind === "message_retracted" || meta.is_retracted === true,
        attachments: list(meta.attachments).length,
      });
      return meta.direction === "sent" ? `You: ${words}` : words;
    }
    case "browsing_day":
      return joined(
        [
          counted(number(meta.total_visits), "visit"),
          joined(names(list(meta.top_domains).slice(0, 4), "domain")),
        ],
        " on ",
      );
    case "work_day": {
      const prs = list(meta.merged_prs);
      const commits = object(meta.commits);
      const repos = Object.keys(object(commits?.by_repo) ?? {}).map((repo) =>
        repo.split("/").at(-1)!,
      );
      const work = joined([
        prs.length ? `${counted(prs.length, "PR")} merged` : null,
        counted(number(commits?.total), "commit"),
        counted(list(meta.releases).length, "release"),
      ]);
      return joined([work, joined(repos.slice(0, 3))], " in ");
    }
    case "contact":
      return joined([
        joined([text(meta.job_title), text(meta.organization)], " at "),
        handleText(text(object(list(meta.handles)[0])?.value)),
      ]);
    case "voice_memo": {
      const seconds = number(meta.duration_seconds);
      if (!seconds) return null;
      const whole = Math.round(seconds);
      return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")} recording`;
    }
    case "handle_classification":
      return text(meta.classification) && keyLabel(text(meta.classification)!);
    case "group_membership":
      return joined([
        counted(number(meta.message_count), "message"),
        text(meta.group_name) && handleText(text(meta.handle)),
      ]);
    case "connection":
      return text(meta.edge_type) && keyLabel(text(meta.edge_type)!);
    case "moment_candidate":
      return joined([
        counted(number(meta.message_count), "message"),
        text(meta.signal) && keyLabel(text(meta.signal)!),
      ]);
    case "relationship_profile":
      return oneLine(text(meta.relationship_summary));
    case "life_event":
      return oneLine(text(meta.summary));
    case "food_order":
      return joined(names(list(meta.items), "name"));
    case "assertion":
      return oneLine(valueLine(record.assertion?.value));
    default:
      return null;
  }
}

/** The content line under a row's name, or null when it would only repeat
 * the name. */
export function recordLine(record: LineRecord, name: string): string | null {
  const own = kindLine(record);
  if (own) return own === name ? null : own;
  const line = bodyLine(record.body);
  if (!line) return null;
  // A body that opens with its own title goes on from there.
  for (const title of [name, withoutOwner(record.title ?? "")])
    if (
      title &&
      line.toLowerCase().startsWith(title.toLowerCase()) &&
      // "Plan" does not open "Planning the next release".
      !/^['’]?[\p{L}\p{N}]/u.test(line.slice(title.length))
    )
      return line.slice(title.length).replace(/^[\s.:,;-]+/, "") || null;
  return line;
}
