import type { EditorialRecord } from "@anipotts/content/editorial/record";
import type { Draft } from "../editorial/draft-store";
import { recordChanges, type RecordChange } from "./record-changes";

/** One sitting of writing: every save with no long pause
 * between them, and nothing large taken out. */
export type EditSession = {
  /** The text as it stood at the end of the sitting. */
  latest: Draft;
  /** What the sitting changed. Null while the save before it is not loaded. */
  changes: RecordChange[] | null;
  /** The first save there is. */
  isFirst: boolean;
};

const PAUSE_MS = 10 * 60_000;
/** Typing removes a few characters between saves. Clearing, discarding or
 * restoring takes out far more at once. */
const REPLACED_CHARACTERS = 100;

/** Whether one save took out a large piece of the text before it. That text
 * keeps a row of its own, so it can always be restored. */
function replaced(before: string, after: string): boolean {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end += 1;
  return before.length - start - end >= REPLACED_CHARACTERS;
}

/** Autosave stores a version every few seconds of typing. Reading them back
 * as sittings gives one line per thing the author remembers doing. */
export function editSessions(
  record: EditorialRecord,
  history: readonly Draft[],
  hasOlder: boolean,
): EditSession[] {
  const groups: Draft[][] = [];
  for (const draft of history) {
    const group = groups.at(-1);
    const newer = group?.at(-1);
    if (
      group &&
      newer &&
      newer.updatedAt - draft.updatedAt <= PAUSE_MS &&
      !replaced(draft.source, newer.source)
    )
      group.push(draft);
    else groups.push([draft]);
  }
  return groups.map((group, index) => {
    const latest = group[0]!;
    const before = groups[index + 1]?.[0];
    const isFirst = !before && !hasOlder;
    return {
      latest,
      isFirst,
      changes: before
        ? recordChanges(record, before.source, latest.source)
        : isFirst && group.length > 1
          ? recordChanges(record, group.at(-1)!.source, latest.source)
          : null,
    };
  });
}
