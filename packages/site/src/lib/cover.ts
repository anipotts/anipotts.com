import entries from "./cover-miniatures.json";

interface Cover {
  width: number;
  height: number;
  /** A copy about 20px wide, small enough to travel inside the page. */
  miniature?: string;
}

/** Written by scripts/content/cover-miniatures.mjs. Names under
 * /images/editorial are content hashes, so an entry never goes stale; a cover
 * published since the last run has none and waits on the plain card color. */
export function cover(src: string): Cover | undefined {
  return (entries as Record<string, Cover>)[src];
}
