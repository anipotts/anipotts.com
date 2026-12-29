import entries from "./covers.json";

interface Cover {
  width: number;
  height: number;
  /** What most of the picture is, to fill its frame while it downloads. */
  color: string;
}

/** Written by scripts/content/covers.mjs. Names under
 * /images/editorial are content hashes, so an entry never goes stale; a cover
 * published since the last run has none and waits on the plain card color. */
export function cover(src: string): Cover | undefined {
  return (entries as Record<string, Cover>)[src];
}
