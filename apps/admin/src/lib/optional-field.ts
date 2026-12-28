import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";

/** Takes a field out of the text at the top. */
export function removeField(
  source: string,
  field: string | readonly string[],
): string {
  const path = typeof field === "string" ? [field] : [...field];
  const parsed = parseEditorialSource(source);
  if (!parsed.document.hasIn(path)) return source;
  parsed.document.deleteIn(path);
  const yaml = parsed.document
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/gu, parsed.newline);
  return `${parsed.opening}${yaml}${parsed.closing}${parsed.body}`;
}

/** Sets an optional text field. Clearing it removes it, because an empty
 * address or a YAML null is not the same as absent. */
export function setOptionalField(
  source: string,
  field: string | readonly string[],
  value: string,
): string {
  const path = typeof field === "string" ? [field] : [...field];
  return value.trim()
    ? setEditorialField(source, path, value)
    : removeField(source, path);
}
