import type { CatalogRecord } from "../components/astryx/EditorialApp";
import type { AdminSearchResult } from "../data/admin-search";
import type { EditorialInventoryStatus } from "./editorial-inventory-projection";

export type OverviewContentSnapshot = {
  /** Records with work left in them, newest change first. */
  content: CatalogRecord[];
  contentInventory: EditorialInventoryStatus;
  contentActivity: Array<{
    id: string;
    recordId?: string;
    title: string;
    href: string;
    collection: string;
    projectIdentity?: CatalogRecord["projectIdentity"];
    updated: NonNullable<CatalogRecord["updated"]>;
  }>;
  activityTruncated: boolean;
  searchEntries: AdminSearchResult[];
};

/** A draft, or a live record with changes that aren't out yet. */
export const unfinished = (
  record: Pick<CatalogRecord, "status" | "changesPending">,
) => record.status === "draft" || record.changesPending === true;
