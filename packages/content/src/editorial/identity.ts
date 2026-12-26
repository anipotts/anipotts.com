import type { EditorialRecord } from "./record.js";

/** The rules for a record's identity. ./record builds its schema from the same
 * constants; this check is for browser code that must not load zod. */
export const PAGE_IDS = [
  "home",
  "work",
  "writing",
  "systems",
  "newsletter",
] as const;
export const RECORD_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_RECORD_ID = 120;

/** What editorialRecordSchema accepts, or null. */
export function parseEditorialIdentity(value: unknown): EditorialRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { kind, id, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length || typeof id !== "string") return null;
  if (kind === "page") {
    const page = PAGE_IDS.find((item) => item === id);
    return page ? { kind, id: page } : null;
  }
  if (kind !== "work" && kind !== "writing") return null;
  return id.length <= MAX_RECORD_ID && RECORD_ID.test(id) ? { kind, id } : null;
}
