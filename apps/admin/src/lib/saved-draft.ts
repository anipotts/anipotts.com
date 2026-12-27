import type { SaveState } from "./home-autosave";

export type SavedDraft = Readonly<{ source: string; revision: number }>;

/** The text on screen and the revision that holds exactly it, once the server
 * has confirmed the save. Null while anything newer is still on its way. */
export function savedDraft(state: SaveState | null): SavedDraft | null {
  if (
    !state ||
    state.status !== "saved" ||
    state.saveFailed ||
    state.conflict ||
    !Number.isSafeInteger(state.revision) ||
    state.revision < 1
  )
    return null;
  return { source: state.source, revision: state.revision };
}
