import type { DataRead, DataResult } from "../data/personal-context";
import type { DataReader } from "./data-read-session";

/**
 * Development preview reader over a synthetic dataset, shaped like the
 * private reader's personal_context_data_v1 responses. Pages pass the dataset
 * only when `import.meta.env.DEV` is true, so no fixture data ships; this
 * function holds no data of its own.
 */
export type DataFixture = {
  status: Record<string, unknown>;
  records: Array<Record<string, unknown>>;
  sources: Array<Record<string, unknown>>;
  /** When the synthetic source times were written. The preview moves them
   * to its own now; a replayed capture has none and keeps its real times. */
  sources_as_of?: string;
  /** Each service's panel_v1 reply by name, synthetic. */
  panels?: Record<string, unknown>;
  /** The life wiki's target contract, synthetic. */
  knowledge?: import("./private-reader-knowledge").KnowledgeFixture;
  /** The encyclopedia, synthetic. */
  wiki?: import("./private-reader-wiki").WikiFixture;
};

const PAGE = 20;
/** How much of a body a list item carries, as System cuts it. */
const LIST_BODY = 1200;
const opening = (body: unknown) =>
  typeof body === "string" ? body.slice(0, LIST_BODY) : null;
/** Messages on each side of the one a conversation is read around. */
const AROUND = 12;

/** One message as System lists it in a conversation. */
function messageLine(record: Record<string, unknown>) {
  const metadata = record.metadata as {
    direction?: string;
    attachments?: unknown[];
  };
  return {
    record_id: record.record_id,
    kind: record.kind,
    body: opening(record.body),
    body_truncated: false,
    occurred_at: record.occurred_at,
    tier: record.tier,
    conversation: record.conversation,
    direction: metadata.direction,
    attachments: metadata.attachments?.length ?? 0,
  };
}

/** Source times the fixture writes, moved to the reader's own now. */
const SOURCE_TIMES = [
  "first_observed_at",
  "last_observed_at",
  "last_success_at",
  "last_sync_at",
  "held_from",
  "held_to",
] as const;

/** The synthetic sources as of now: every time moves by how long ago they
 * were written, so a live source reads live in a preview on any day. */
function currentSources(fixture: DataFixture): Array<Record<string, unknown>> {
  const written = Date.parse(fixture.sources_as_of ?? "");
  if (!Number.isFinite(written)) return fixture.sources;
  const shift = Date.now() - written;
  return fixture.sources.map((source) => {
    const moved = { ...source };
    for (const key of SOURCE_TIMES) {
      const at = Date.parse(String(source[key] ?? ""));
      if (typeof source[key] === "string" && Number.isFinite(at))
        moved[key] = new Date(at + shift).toISOString();
    }
    return moved;
  });
}

export function createFixtureReader(fixture: DataFixture): DataReader {
  const ready = (data: Record<string, unknown>): DataResult => ({
    state: "ready",
    scope: "owner",
    observedAt: new Date().toISOString(),
    data,
  });
  const page = (items: unknown[], offset = 0, limit = PAGE) => ({
    items: items.slice(offset, offset + limit),
    total: items.length,
    next_offset: offset + limit < items.length ? offset + limit : null,
  });
  return async (request: DataRead) => {
    switch (request.method) {
      case "status":
        return ready(fixture.status);
      case "sources":
        return ready(page(currentSources(fixture), request.offset));
      case "search": {
        const q = request.q.trim().toLowerCase();
        const matches = fixture.records
          .filter((record) => !request.kind || record.kind === request.kind)
          .filter(
            (record) => !request.source || record.source_id === request.source,
          )
          .filter(
            (record) =>
              !q || `${record.title} ${record.body}`.toLowerCase().includes(q),
          )
          // System's order (store.timeline): records with an occurred date
          // first, newest occurred first as stored text, then observed.
          .sort(
            (a, b) =>
              Number(!a.occurred_at) - Number(!b.occurred_at) ||
              String(b.occurred_at ?? "").localeCompare(
                String(a.occurred_at ?? ""),
              ) ||
              String(b.observed_at).localeCompare(String(a.observed_at)),
          )
          .map(({ revisions: _revisions, ...item }) => ({
            ...item,
            body: opening(item.body),
          }));
        return ready({
          ...page(matches, request.offset, request.limit),
          ...(request.source !== undefined ? { source: request.source } : {}),
        });
      }
      case "get": {
        const record = fixture.records.find(
          (item) => item.record_id === request.id,
        );
        return record
          ? ready({ ...record, body_offset: 0, next_body_offset: null })
          : { state: "not_found", message: "Not in the fixture." };
      }
      case "conversation": {
        const chatOf = (record: Record<string, unknown>) =>
          (record.conversation as { id?: string } | undefined)?.id;
        const open = fixture.records.find(
          (item) => item.record_id === request.id,
        );
        const chat = open && chatOf(open);
        if (!chat) return { state: "not_found", message: "Not a message." };
        const thread = fixture.records
          .filter((record) => chatOf(record) === chat)
          .sort((a, b) =>
            String(a.occurred_at).localeCompare(String(b.occurred_at)),
          );
        const at = thread.indexOf(open);
        const from = Math.max(0, at - AROUND);
        const to = at + AROUND + 1;
        return ready({
          items: thread.slice(from, to).map(messageLine),
          earlier: from > 0,
          later: to < thread.length,
        });
      }
      case "conversations": {
        const chats = new Map<string, Array<Record<string, unknown>>>();
        let unplaced = 0;
        for (const record of fixture.records) {
          if (record.kind !== "message" && record.kind !== "message_retracted")
            continue;
          const chat = (record.conversation as { id?: string } | undefined)?.id;
          if (!chat) unplaced += 1;
          else chats.set(chat, [...(chats.get(chat) ?? []), record]);
        }
        const items = [...chats.values()]
          .map((messages) => {
            const newest = messages.reduce((a, b) =>
              String(b.occurred_at) > String(a.occurred_at) ? b : a,
            );
            const { conversation, ...latest } = messageLine(newest);
            return {
              ...(conversation as Record<string, unknown>),
              messages: messages.length,
              last_at: newest.occurred_at,
              latest,
            };
          })
          .sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)));
        return ready({
          ...page(items, request.offset, request.limit),
          unplaced,
        });
      }
      default:
        return { state: "invalid", message: "Not in the fixture." };
    }
  };
}
