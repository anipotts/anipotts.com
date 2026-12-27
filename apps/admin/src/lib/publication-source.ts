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

/** What Publish sends: the draft made visible, without the project parts
 * nobody wrote in. Only the owner's tap on Publish calls this, so opening the
 * sheet never changes a draft. */
export function publicationSource(
  record: EditorialRecord,
  source: string,
  now = new Date(),
): string {
  const visible = visibleSource(record, source, now);
  if (record.kind !== "work") return visible;
  const parsed = parseEditorialSource(visible);
  const empty = emptyProjectParts(parsed.data as Record<string, unknown>);
  if (!empty.length) return visible;
  // Last first, so the places before each one hold.
  for (const path of empty.reverse()) parsed.document.deleteIn(path);
  return `${parsed.opening}${parsed.document.toString({ lineWidth: 0 }).replace(/\r?\n/gu, parsed.newline)}${parsed.closing}${parsed.body}`;
}
