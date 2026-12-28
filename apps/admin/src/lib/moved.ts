/** The list with one entry a place up or down; the same list at an end. */
export function moved<T>(
  list: readonly T[],
  index: number,
  direction: -1 | 1,
): T[] {
  const next = [...list];
  const other = index + direction;
  if (index < 0 || index >= next.length || other < 0 || other >= next.length)
    return next;
  [next[index], next[other]] = [next[other]!, next[index]!];
  return next;
}
