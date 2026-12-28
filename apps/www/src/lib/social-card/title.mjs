/** Sets a title on a social card: the largest size at which it fits. */

const MAX_SIZE = 110;
const MIN_SIZE = 56;
const SIZE_STEP = 6;
const MAX_LINES = 3;
const LEADING = 1.1;
/** 1200 wide less the 48 pixel padding on both sides. */
export const TITLE_WIDTH = 1104;

/** Breaks words into the fewest lines that fit, then narrows the measure
 * while the count holds, so the last line is not left with one short word. */
function wrap(words, width, measure) {
  const breakAt = (limit) => {
    const lines = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > limit) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    return [...lines, line];
  };
  const widest = (lines) => Math.max(...lines.map(measure));
  let best = breakAt(width);
  if (widest(best) > width) return null;
  for (;;) {
    const narrower = breakAt(widest(best) - 0.01);
    if (narrower.length > best.length || widest(narrower) >= widest(best))
      return best;
    best = narrower;
  }
}

/** Returns the size and lines for a title, or null when the face is missing
 * one of its letters. Symbols the face lacks, such as emoji, are dropped. */
export function fitTitle(font, title) {
  const characters = [...title.normalize("NFC").replace(/\s+/gu, " ").trim()];
  const has = (character) =>
    character === " " || font.has(character.codePointAt(0));
  if (characters.some((c) => !has(c) && /[\p{L}\p{N}]/u.test(c))) return null;
  const words = characters.filter(has).join("").split(" ").filter(Boolean);
  if (!words.length) return null;
  const at = (size, list) =>
    wrap(
      list,
      TITLE_WIDTH,
      (text) => (font.measure(text) * size) / font.unitsPerEm,
    );
  for (let size = MAX_SIZE; size >= MIN_SIZE; size -= SIZE_STEP) {
    const lines = at(size, words);
    if (lines && lines.length <= MAX_LINES)
      return { size, lineHeight: size * LEADING, lines };
  }
  // Longer than three lines at the smallest size: keep what fits.
  for (let count = words.length - 1; count > 0; count--) {
    const kept = [...words.slice(0, count)];
    kept[count - 1] += "…";
    const lines = at(MIN_SIZE, kept);
    if (lines && lines.length <= MAX_LINES)
      return { size: MIN_SIZE, lineHeight: MIN_SIZE * LEADING, lines };
  }
  return null;
}
