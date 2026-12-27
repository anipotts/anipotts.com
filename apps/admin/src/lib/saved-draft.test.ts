import { expect, it } from "vitest";
import type { SaveState } from "./home-autosave";
import { savedDraft } from "./saved-draft";

const saved: SaveState = {
  source: "Acknowledged source",
  revision: 3,
  status: "saved",
  conflict: null,
};

it("gives the text only once the server has exactly it", () => {
  expect(savedDraft(saved)).toEqual({ source: saved.source, revision: 3 });
  expect(savedDraft(null)).toBeNull();
  for (const status of ["unsaved", "saving", "conflict"] as const)
    expect(savedDraft({ ...saved, status })).toBeNull();
  for (const revision of [0, -1, 1.5, Infinity, NaN])
    expect(savedDraft({ ...saved, revision })).toBeNull();
  expect(savedDraft({ ...saved, saveFailed: true })).toBeNull();
});
