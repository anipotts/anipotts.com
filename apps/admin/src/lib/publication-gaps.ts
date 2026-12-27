import type { EditorialRecord } from "@anipotts/content/editorial/record";

/** Text a page cannot go live without, though the schema lets it be empty.
 * The Publish sheet and the publisher both ask, so neither can miss it. */
export function publicationGaps(
  record: EditorialRecord,
  data: unknown,
): string[] {
  const path =
    record.kind !== "page"
      ? ["title"]
      : record.id === "home"
        ? ["sections", "intro", "heading"]
        : null;
  if (!path) return [];
  const value = path.reduce<unknown>(
    (current, key) =>
      current && typeof current === "object"
        ? (current as Record<string, unknown>)[key]
        : undefined,
    data,
  );
  return typeof value === "string" && value.trim() ? [] : [path.join(".")];
}
