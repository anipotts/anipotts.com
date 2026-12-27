import {
  parseEditorialSource,
  setEditorialField,
  type EditorialRecord,
} from "@anipotts/content/editorial/source";

/** What Publish sends: the draft made visible. Only the owner's tap on
 * Publish calls this, so opening the sheet never changes a draft. */
export function publicationSource(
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
