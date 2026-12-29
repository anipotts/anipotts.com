/** Compare by code point so Node and workerd agree. */
export function compareSlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Highest rank or newest date first. Undated entries use the epoch. */
export function byRankThenSlug<T>(
  rank: (entry: T) => number | undefined,
  slug: (entry: T) => string,
) {
  return (a: T, b: T): number =>
    (rank(b) ?? 0) - (rank(a) ?? 0) || compareSlug(slug(a), slug(b));
}
