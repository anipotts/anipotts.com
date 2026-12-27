import {
  parseEditorialSource,
  setEditorialField,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";
import { emptyProjectParts } from "./empty-project-parts";

/** The draft made visible, with every part still where the form shows it. */
export function visibleSource(
  record: EditorialRecord,
  source: string,
  now = new Date(),
): string {
  const data = parseEditorialSource(source).data as Record<string, unknown>;
  if (record.kind === "writing" && data.status === "draft") {
    const next = setEditorialField(source, ["status"], "published");
    return data.published_at
      ? next
      : setEditorialField(next, ["published_at"], now.toISOString());
  }
  if (record.kind === "work" && data.public_state === "hidden")
    return setEditorialField(source, ["public_state"], "listed");
  return source;
}

/** The text without the project parts nobody wrote in. */
function withoutEmptyParts(record: EditorialRecord, source: string): string {
  if (record.kind !== "work") return source;
  const parsed = parseEditorialSource(source);
  const empty = emptyProjectParts(parsed.data as Record<string, unknown>);
  if (!empty.length) return source;
  // Last first, so the places before each one hold.
  for (const path of empty.reverse()) parsed.document.deleteIn(path);
  return `${parsed.opening}${parsed.document.toString({ lineWidth: 0 }).replace(/\r?\n/gu, parsed.newline)}${parsed.closing}${parsed.body}`;
}

/** What Publish sends: the draft made visible, without its unwritten parts.
 * Only the owner's tap on Publish calls this, so opening the sheet never
 * changes a draft. */
export function publicationSource(
  record: EditorialRecord,
  source: string,
  now = new Date(),
): string {
  return withoutEmptyParts(record, visibleSource(record, source, now));
}

/** What Preview draws, so a draft can be looked at before its one-line
 * summary is written. The stored draft never changes. */
export function previewableSource(
  record: EditorialRecord,
  source: string,
): string {
  const text = withoutEmptyParts(record, source);
  const key =
    record.kind === "work"
      ? "card_copy"
      : record.kind === "writing"
        ? "summary"
        : null;
  if (!key) return text;
  const data = parseEditorialSource(text).data as Record<string, unknown>;
  return data[key] === "" ? setEditorialField(text, [key], "Summary") : text;
}
