const blank = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && !value.trim());
const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value : [];

/** Sections, paragraphs and roadmap items that were added and never written
 * in. Publishing leaves them out. A part with a photo or a heading counts as
 * written, so what it still needs is asked for. */
export function emptyProjectParts(
  data: Record<string, unknown>,
): (string | number)[][] {
  const paths: (string | number)[][] = [];
  rows(data.story).forEach((section, index) => {
    if (!section || !Array.isArray(section.paragraphs)) return;
    const written = section.paragraphs.some((text) => !blank(text));
    if (!written && blank(section.title) && !section.media)
      paths.push(["story", index]);
    else if (written)
      section.paragraphs.forEach((text, paragraph) => {
        if (blank(text)) paths.push(["story", index, "paragraphs", paragraph]);
      });
  });
  rows(data.technical).forEach((section, index) => {
    if (section && blank(section.title) && blank(section.content))
      paths.push(["technical", index]);
  });
  rows(data.roadmap).forEach((item, index) => {
    if (item && blank(item.text)) paths.push(["roadmap", index]);
  });
  return paths;
}
