import type { ProjectedRecord } from "./editorial-inventory-projection";

export type SiteLink = { href: string; title: string };

/** The id of the list that link fields suggest from as they are typed in. */
export const SITE_LINKS = "site-links";

const pages: Record<string, string> = {
  home: "/",
  workPage: "/work",
  writingPage: "/writing",
  systemsPage: "/systems",
};

/** Everything on the website that a link can point to. */
export function siteLinks(records: readonly ProjectedRecord[]): SiteLink[] {
  return records.flatMap((record) => {
    const href =
      pages[record.collection] ??
      (record.projectPlace
        ? `/work/${record.projectPlace.slug}`
        : record.publishedSlug
          ? `/writing/${record.publishedSlug}`
          : null);
    return href ? [{ href, title: record.title }] : [];
  });
}
