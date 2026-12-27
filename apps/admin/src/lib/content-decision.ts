import type { CatalogRecord } from "../components/astryx/EditorialApp";

const LIVE = new Set(["published", "featured", "listed"]);

/** What a library row says beyond its title, and where it sorts. */
export type ContentDecision = {
  /** It is on the website, and the text in here is newer. */
  edited: boolean;
  priority: number;
  /** The private draft state could not be read for this record. */
  unavailable?: true;
};
export function contentDecision(
  record: CatalogRecord,
  privateStateAvailable = true,
): ContentDecision {
  if (record.capabilities?.reviewOnly) return { edited: false, priority: 3 };
  if (!privateStateAvailable && record.privateRevision === undefined)
    return { edited: false, unavailable: true, priority: 3 };
  if (record.changesPending && LIVE.has(record.status))
    return { edited: true, priority: 0 };
  return { edited: false, priority: record.status === "draft" ? 1 : 4 };
}
