import type { EditorialRecord } from "@anipotts/content/editorial/record";
import {
  validateEditorialSource,
  type parseEditorialSource,
} from "@anipotts/content/editorial/source";
import { editorialFields, type EditorialField } from "./editorial-fields";
import { editableHomeSummary } from "./rich-text";

export const requiredField = "This field is required.";
export const fieldKey = (field: { path: string[] }) => field.path.join(".");

export type DraftFieldValues = {
  fields: EditorialField[];
  /** The text of each field, in the order of `fields`. */
  values: string[];
  /** Problems by field key, including fields the form does not show. */
  errors: Map<string, string>;
  /** False while the source cannot be read, so the fields are read-only. */
  parseable: boolean;
  valid: boolean;
  /** The record's own address part, or its id while the slug is unusable. */
  destinationId: string;
  /** Publishing this source would hide the record or is not available. */
  unsupportedPublication: boolean;
  metadata: Record<string, unknown>;
  /** Project story sections that can hold media. */
  storyMediaIndexes: number[];
  /** Null when the homepage selection is malformed and needs repair. */
  homepageWritingSlugs: string[] | null;
  homepageWritingLimit: number;
  body: string;
};

type Parsed = ReturnType<typeof parseEditorialSource>;

/** A list of names in the metadata; empty when absent or malformed. */
function stringsAt(metadata: unknown, path: string[]): string[] {
  const list = path.reduce<unknown>(
    (value, key) =>
      value && typeof value === "object"
        ? (value as Record<string, unknown>)[key]
        : undefined,
    metadata,
  );
  return Array.isArray(list)
    ? list.filter((name): name is string => typeof name === "string")
    : [];
}

/** What the form shows for a draft's source. */
export function readDraftFields(
  record: EditorialRecord,
  source: string,
  parsed: Parsed | null,
): DraftFieldValues {
  const draft: DraftFieldValues = {
    fields: editorialFields(record),
    values: [],
    errors: new Map(),
    parseable: false,
    valid: false,
    destinationId: record.id,
    unsupportedPublication: false,
    metadata: {},
    storyMediaIndexes: [],
    homepageWritingSlugs: [],
    homepageWritingLimit: 3,
    body: "",
  };
  if (!parsed) return draft;
  try {
    draft.parseable = true;
    const metadata = parsed.data as Record<string, unknown>;
    draft.metadata = metadata;
    draft.body = parsed.body;
    if (Array.isArray(metadata.story)) {
      draft.storyMediaIndexes = metadata.story.flatMap((section, index) =>
        section && typeof section === "object" ? [index] : [],
      );
    }
    draft.unsupportedPublication =
      (record.kind === "writing" && metadata.status !== "published") ||
      (record.kind === "work" &&
        !["featured", "listed"].includes(String(metadata.public_state))) ||
      (record.kind === "page" && record.id === "newsletter");
    const configuredSlug = metadata.slug;
    if (
      record.kind !== "page" &&
      typeof configuredSlug === "string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(configuredSlug)
    )
      draft.destinationId = configuredSlug;
    draft.fields = editorialFields(record, parsed.data);
    draft.values = draft.fields.map((field) =>
      String(parsed.document.getIn(field.path) ?? field.defaultValue ?? ""),
    );
    if (record.kind === "page" && record.id === "home") {
      const sections = metadata.sections;
      const writingSection =
        sections && typeof sections === "object"
          ? (sections as Record<string, unknown>).latest_thoughts
          : null;
      const rawSelection =
        writingSection && typeof writingSection === "object"
          ? (writingSection as Record<string, unknown>).writing_slugs
          : null;
      const selected = rawSelection === undefined ? [] : rawSelection;
      draft.homepageWritingSlugs =
        Array.isArray(selected) &&
        selected.every((slug) => typeof slug === "string")
          ? selected
          : null;
      const limit = parsed.document.getIn([
        "sections",
        "latest_thoughts",
        "limit",
      ]);
      if (typeof limit === "number" && Number.isInteger(limit) && limit > 0)
        draft.homepageWritingLimit = limit;
      draft.fields.forEach((field, index) => {
        if (!field.formatPath) return;
        draft.values[index] = editableHomeSummary(
          draft.values[index] ?? "",
          field.mentionKeysPath
            ? stringsAt(metadata, field.mentionKeysPath)
            : [],
          (
            parsed.data as {
              mentions: Parameters<typeof editableHomeSummary>[2];
            }
          ).mentions,
          parsed.document.getIn(field.formatPath) === "markdown",
        );
      });
    }
    const validation = validateEditorialSource(record, source, parsed);
    draft.valid = validation.success;
    if (!validation.success)
      for (const issue of validation.error.issues)
        draft.errors.set(
          issue.path.join("."),
          issue.code === "too_small" &&
            issue.origin === "string" &&
            issue.minimum === 1
            ? requiredField
            : issue.message,
        );
  } catch {
    /* Source remains editable and recoverable while malformed. */
  }
  return draft;
}
