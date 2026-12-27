import {
  parseEditorialSource,
  setEditorialField,
} from "@anipotts/content/editorial/source";

/** Sets an optional text field. Clearing it removes it, because an empty
 * address or a YAML null is not the same as absent. */
export function setOptionalField(
  source: string,
  field: string,
  value: string,
): string {
  if (value.trim()) return setEditorialField(source, [field], value);
  const parsed = parseEditorialSource(source);
  if (!parsed.document.has(field)) return source;
  parsed.document.delete(field);
  const yaml = parsed.document
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/gu, parsed.newline);
  return `${parsed.opening}${yaml}${parsed.closing}${parsed.body}`;
}
