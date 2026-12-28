import type { EditorialRecord } from "@anipotts/content/editorial/record";
import { parseEditorialSource } from "@anipotts/content/editorial/source";
import { editorialFields } from "./editorial-fields";

export type RecordChange = { label: string; before: string; after: string };

const names: Record<string, string> = {
  artifact_label: "Link label",
  artifact_type: "Link type",
  artifact_url: "Source or demo link",
  card_copy_compact: "Shorter summary for phones",
  card_title: "Short title for cards",
  catalog_group: "Project group",
  content_type: "Type",
  featured: "Featured card",
  homepage_order: "Order on the homepage",
  homepage_placement: "On the homepage",
  latest_thoughts: "Writing",
  limit: "How many to show",
  link_live: "Website link",
  link_repo: "Repository link",
  logo_alt: "Logo description",
  logo_src: "Logo",
  logo_tone: "Logo colors",
  past_work: "Work",
  preview_media: "Cover image",
  marks: "Apps",
  project_slugs: "Projects",
  public_state: "On the Work page",
  published_at: "Publication date",
  slug: "Address",
  sources: "Everyday apps",
  sort_order: "Order on the Work page",
  story: "Story",
  technical: "Technical section",
  visible: "Shown",
  writing_slugs: "Articles",
};

/** Set by the editor itself, never written by the author. */
const internal = (path: string[]) =>
  path.some(
    (part) =>
      part === "mention_keys" ||
      part === "former_slugs" ||
      part.endsWith("_format"),
  );

function name(path: string[]): string {
  const words = path
    .filter((part) => part !== "sections" && part !== "site_settings")
    .map((part) =>
      /^\d+$/u.test(part)
        ? String(Number(part) + 1)
        : (names[part] ?? part.replaceAll("_", " ")),
    );
  // "Story 2 title", and "Work label" for a named section's own field.
  const text = words
    .map((word, index) => (index ? word.toLowerCase() : word))
    .join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function display(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(display).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  !(value instanceof Date);
const isRows = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.length > 0 && value.every(isObject);

/** Every difference between two versions, named the way the editor names it.
 * Empty when either version cannot be read. */
export function recordChanges(
  record: EditorialRecord,
  before: string,
  after: string,
): RecordChange[] {
  if (before === after) return [];
  let previous: ReturnType<typeof parseEditorialSource>;
  let next: typeof previous;
  try {
    previous = parseEditorialSource(before);
    next = parseEditorialSource(after);
  } catch {
    return [];
  }
  const changes: RecordChange[] = [];
  const add = (label: string, old: unknown, current: unknown) => {
    const change = { label, before: display(old), after: display(current) };
    if (change.before !== change.after) changes.push(change);
  };
  const seen = new Set<string>();
  for (const field of [
    ...editorialFields(record, next.data),
    ...editorialFields(record, previous.data),
  ]) {
    const key = field.path.join(".");
    if (seen.has(key)) continue;
    seen.add(key);
    add(
      field.label,
      previous.document.getIn(field.path) ?? field.defaultValue,
      next.document.getIn(field.path) ?? field.defaultValue,
    );
  }
  const visit = (old: unknown, current: unknown, path: string[]) => {
    if (seen.has(path.join(".")) || internal(path)) return;
    const rows = isRows(old) || isRows(current);
    if (rows || isObject(old) || isObject(current)) {
      const left = (old ?? {}) as Record<string, unknown>;
      const right = (current ?? {}) as Record<string, unknown>;
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
        visit(left[key], right[key], [...path, key]);
      return;
    }
    add(name(path), old, current);
  };
  visit(previous.data ?? {}, next.data ?? {}, []);
  add(
    record.kind === "work" ? "Main text" : "Text",
    previous.body.trim(),
    next.body.trim(),
  );
  return changes;
}
