import type { DataReader } from "./data-read-session";

/**
 * Reads while "Hide private" is on: what a record is, where it came from and
 * when, and none of its words. System's reader holds the rest back
 * (`covered=1`, memory/personal_context/covered.py), so it never reaches this
 * browser. This keeps the same list, so a reply that carried more would still
 * lose it here before any view holds it.
 */
const RECORD_FIELDS = [
  "covered",
  "record_id",
  "kind",
  "source_id",
  "status",
  "tier",
  "observed_at",
  "occurred_at",
  "date_precision",
] as const;

/** What the page's own checks ask of any record's text: that there is none. */
export const NO_TEXT = {
  revision_id: "",
  body: "",
  body_offset: 0,
  next_body_offset: null,
} as const;

function bare(value: unknown): Record<string, unknown> {
  const record = (value ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    RECORD_FIELDS.flatMap((key) => (key in record ? [[key, record[key]]] : [])),
  );
}

/** A conversation that is listed: when it was last used, and nothing of who it
 * is with. */
function bareChat(value: unknown): Record<string, unknown> {
  const { latest } = (value ?? {}) as Record<string, unknown>;
  return { covered: true, latest: bare(latest) };
}

/** A search sends no words and a conversation is not read: which records match
 * a word, and who a message is with, are private too. */
export function coveredReader(read: DataReader): DataReader {
  return async (request, signal) => {
    if (request.method === "conversation")
      return { state: "invalid", message: "Private content is hidden." };
    const result = await read(
      request.method === "search" ? { ...request, q: "" } : request,
      signal,
    );
    if (result.state !== "ready") return result;
    const { data } = result;
    if (request.method === "get")
      return { ...result, data: { ...bare(data), ...NO_TEXT } };
    if (request.method === "search")
      return {
        ...result,
        data: { ...data, items: (data.items as unknown[]).map(bare) },
      };
    if (request.method === "conversations") {
      const { items, total, next_offset } = data;
      return {
        ...result,
        data: { items: (items as unknown[]).map(bareChat), total, next_offset },
      };
    }
    return result;
  };
}
