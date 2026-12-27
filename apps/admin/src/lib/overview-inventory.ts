import type { CatalogRecord } from "../components/astryx/EditorialApp";
import type { AdminSearchResult } from "../data/admin-search";
import type { EditorialInventoryStatus } from "./editorial-inventory-projection";

export const CONTENT_LIBRARIES = ["pages", "writing", "projects"] as const;
export type ContentLibraryId = (typeof CONTENT_LIBRARIES)[number];

/** One library in a few figures. */
export type LibrarySummary = {
  records: number;
  drafts: number;
  /** Live records with changes that aren't out yet. */
  changed: number;
  /** When any of its records last changed. */
  updatedAt: string | null;
};

export type OverviewContentSnapshot = {
  libraries: Record<ContentLibraryId, LibrarySummary>;
  contentInventory: EditorialInventoryStatus;
  searchEntries: AdminSearchResult[];
};

type Counted = Pick<
  CatalogRecord,
  "href" | "status" | "changesPending" | "collection" | "updated"
>;

const libraryOf = ({ collection, href }: Counted): ContentLibraryId =>
  collection === "projects" || href.startsWith("/content/projects/")
    ? "projects"
    : collection === "writing" || href.startsWith("/content/writing/")
      ? "writing"
      : "pages";

export function summarizeLibraries(
  records: readonly Counted[],
): OverviewContentSnapshot["libraries"] {
  const empty = (): LibrarySummary => ({
    records: 0,
    drafts: 0,
    changed: 0,
    updatedAt: null,
  });
  const libraries = { pages: empty(), writing: empty(), projects: empty() };
  for (const record of records) {
    const library = libraries[libraryOf(record)];
    library.records += 1;
    if (record.status === "draft") library.drafts += 1;
    else if (record.changesPending) library.changed += 1;
    const at = record.updated?.at;
    if (
      at &&
      (!library.updatedAt || Date.parse(at) > Date.parse(library.updatedAt))
    )
      library.updatedAt = at;
  }
  return libraries;
}
