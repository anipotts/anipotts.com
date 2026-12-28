import { isAlias, isMap, isNode, parseDocument, visit } from "yaml";
import {
  homepageSchema,
  listingPageSchema,
  newsletterPageSchema,
  systemsPageSchema,
  workPageSchema,
} from "../public/pages.js";
import { projectSchema, writingSchema } from "../public/schema.js";
import { editorialRecordPath as layoutRecordPath } from "./layout.js";
import {
  MAX_SOURCE_BYTES,
  editorialRecordSchema,
  type EditorialRecord,
} from "./record.js";

const pageSchemas = {
  home: homepageSchema,
  work: workPageSchema,
  writing: listingPageSchema,
  systems: systemsPageSchema,
  newsletter: newsletterPageSchema,
} as const;

export { MAX_SOURCE_BYTES, editorialRecordSchema, type EditorialRecord };

/** Paths are derived only from validated identities, never supplied by clients. */
export function editorialRecordPath(input: unknown): string {
  return layoutRecordPath(editorialRecordSchema.parse(input));
}

export class SourceError extends Error {
  constructor(
    public readonly code:
      | "source_too_large"
      | "invalid_frontmatter"
      | "unsafe_yaml"
      | "invalid_field",
  ) {
    super(code);
    this.name = "SourceError";
  }
}

/** Parse without normalizing the source. Invalid intermediate drafts are stored elsewhere unchanged. */
export function parseEditorialSource(source: string) {
  if (new TextEncoder().encode(source).byteLength > MAX_SOURCE_BYTES) {
    throw new SourceError("source_too_large");
  }
  const opening = /^(?:\uFEFF)?---(\r?\n)/u.exec(source);
  if (!opening) throw new SourceError("invalid_frontmatter");
  const closing = /^---[\t ]*(?:\r?\n|$)/gmu;
  closing.lastIndex = opening[0].length;
  const end = closing.exec(source);
  if (!end) throw new SourceError("invalid_frontmatter");
  const yaml = source.slice(opening[0].length, end.index);
  const document = parseDocument(yaml, {
    uniqueKeys: true,
    strict: true,
    schema: "core",
  });
  if (
    document.errors.length ||
    document.warnings.length ||
    !isMap(document.contents)
  ) {
    throw new SourceError("invalid_frontmatter");
  }
  visit(document, (_key, node) => {
    if (
      isAlias(node) ||
      (isNode(node) && (node.tag || ("anchor" in node && node.anchor)))
    ) {
      throw new SourceError("unsafe_yaml");
    }
  });
  const data: unknown = document.toJS({ maxAliasCount: 0 });
  return {
    document,
    data,
    body: source.slice(end.index + end[0].length),
    opening: opening[0],
    closing: end[0],
    newline: opening[1]!,
  };
}

/** Preserve the original bytes on no-op edits, and retain YAML nodes/comments on real edits. */
export function setEditorialField(
  source: string,
  path: readonly string[],
  value: unknown,
): string {
  if (
    !path.length ||
    path.some(
      (part) =>
        !part || ["__proto__", "constructor", "prototype"].includes(part),
    )
  ) {
    throw new SourceError("invalid_field");
  }
  const parsed = parseEditorialSource(source);
  const existing: unknown = parsed.document.getIn([...path]);
  if (Object.is(existing, value)) return source;
  parsed.document.setIn([...path], value);
  const yaml = parsed.document
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/gu, parsed.newline);
  return `${parsed.opening}${yaml}${parsed.closing}${parsed.body}`;
}

/** Replaces the text after the fields. */
export function setEditorialBody(source: string, body: string): string {
  const parsed = parseEditorialSource(source);
  const head = source.slice(0, source.length - parsed.body.length);
  // A file may end at its closing line, which needs an end before any text.
  return head.endsWith("\n") || !body
    ? head + body
    : `${head}${parsed.newline}${body}`;
}

export function validateEditorialSource(
  record: EditorialRecord,
  source: string,
  parsed = parseEditorialSource(source),
) {
  const identity = editorialRecordSchema.parse(record);
  const schema =
    identity.kind === "page"
      ? pageSchemas[identity.id]
      : identity.kind === "work"
        ? projectSchema
        : writingSchema;
  return schema.safeParse(parsed.data);
}
