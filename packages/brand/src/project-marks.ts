/** Project identity assets already owned by the public site. URL imports let
 * each app emit/cache the same source artwork without duplicating files or
 * fetching remote favicons. Where the public file was drawn for a large card,
 * `marks/projects` holds the same mark drawn for a 20px row. */
import agents from "../../../apps/www/public/images/brand/agents-favicon.svg?url&no-inline";
import chainedchat from "../marks/projects/chainedchat.svg?url&no-inline";
import npm from "../../../apps/www/public/images/brand/npm-icon.svg?url&no-inline";
import chrome from "../../../apps/www/public/images/brand/google-chrome-logo.svg?url&no-inline";
import nyu from "../marks/projects/nyu-purity-test.png?url&no-inline";
import habit from "../../../apps/www/public/images/brand/bad-habit-favicon.png?url&no-inline";
import paragon from "../marks/projects/paragon.png?url&no-inline";
import quantercise from "../marks/projects/quantercise.svg?url&no-inline";
import structured from "../../../apps/www/public/images/brand/structured-ai-mark.svg?url&no-inline";
import claudemon from "../marks/projects/claudemon.svg?url&no-inline";
import saeshify from "../marks/projects/saeshify.svg?url&no-inline";
import rangeMedia from "../marks/projects/range-media-partners.png?url&no-inline";
const PROJECT_MARKS: Readonly<Record<string, string>> = {
  agents,
  chainedchat,
  claudemon,
  "imessage-mcp": npm,
  "quantercise-extension": chrome,
  "nyu-purity-test": nyu,
  "habittracker-obh": habit,
  "pgi-research-platform": paragon,
  "range-media-partners": rangeMedia,
  quantercise,
  saeshify,
  "structured-ai": structured,
};
export function projectMark(id: string | undefined): string | null {
  return id && Object.hasOwn(PROJECT_MARKS, id) ? PROJECT_MARKS[id] : null;
}

/** Marks with their own outline: a mascot, open brackets, a disc. */
const FREE_MARKS: ReadonlySet<string> = new Set([
  chrome,
  nyu,
  saeshify,
  structured,
]);
/** Marks that paint their whole square. */
const OPAQUE_MARKS: ReadonlySet<string> = new Set([
  agents,
  chainedchat,
  claudemon,
  habit,
  npm,
  paragon,
  quantercise,
]);
/** How a tile holds this artwork. `free` is drawn whole; `opaque` is clipped
 * to the tile's corner with nothing behind it, since a plate would bleed
 * through at the corners; anything unknown keeps the plate. */
export function projectMarkFit(src: string): "free" | "opaque" | "plate" {
  if (FREE_MARKS.has(src)) return "free";
  return OPAQUE_MARKS.has(src) ? "opaque" : "plate";
}

/** One-ink marks that take the theme's ink when no tone is saved. */
export function projectMarkTone(src: string): "adaptive" | undefined {
  return src === structured ? "adaptive" : undefined;
}

/** Public files whose small rendition above replaces them in a row. */
const ROW_MARKS: Readonly<Record<string, string>> = {
  "chainedchat-logo.png": chainedchat,
  "claudemon-favicon.svg": claudemon,
  "nyu-purity-test-favicon.png": nyu,
  "paragon-favicon.png": paragon,
  "quantercise-legacy-icon.png": quantercise,
  "range-media-partners-favicon.png": rangeMedia,
};

/** Resolve configured owned artwork to this app's hashed asset, preserving
 * identity choices while avoiding a cross-origin request or a copied file. */
const OWNED_ARTWORK = import.meta.glob<string>(
  "../../../apps/www/public/images/brand/*.{png,svg}",
  { eager: true, query: "?url&no-inline", import: "default" },
);
export function ownedProjectArtwork(src: string | undefined): string | null {
  const prefix = "/images/brand/";
  if (!src?.startsWith(prefix)) return null;
  const name = src.slice(prefix.length);
  if (Object.hasOwn(ROW_MARKS, name)) return ROW_MARKS[name];
  const key = "../../../apps/www/public/images/brand/" + name;
  return Object.hasOwn(OWNED_ARTWORK, key) ? OWNED_ARTWORK[key] : null;
}
