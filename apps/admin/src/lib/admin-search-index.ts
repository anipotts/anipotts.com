import type { AdminSearchResult } from "../data/admin-search";

/**
 * What global search can find beyond the sidebar's destinations. Each
 * workspace provides the rows it has already read, under its own name, and
 * lib/search-sources.ts reads the ones no open page has. A source that
 * arrives later is searchable from then on, and one that is withdrawn (a Data
 * session closing) stops being found.
 */
const sources = new Map<string, readonly AdminSearchResult[]>();
const listeners = new Set<() => void>();
let version = 0;
const announce = () => {
  version += 1;
  for (const listener of listeners) listener();
};

/** Provides `entries` under `source`, replacing what it provided before. A
 * page's own rows also replace the ones search read for itself
 * (`content:search`), which may be older. Returns a function that withdraws
 * exactly these entries. */
export function provideSearchEntries(
  source: string,
  entries: readonly AdminSearchResult[],
): () => void {
  const [name, part] = source.split(":");
  if (part !== "search") sources.delete(`${name}:search`);
  sources.set(source, entries);
  announce();
  return () => {
    if (sources.get(source) !== entries) return;
    sources.delete(source);
    announce();
  };
}

/** Whether a source, or one named under it (`content:overview`), is here. */
export const hasSearchSource = (name: string): boolean =>
  [...sources.keys()].some((key) => key === name || key.startsWith(`${name}:`));

const PRIVATE_DOMAINS: ReadonlySet<string> = new Set(["data", "wiki"]);

/** Every provided row once, in the order the sources arrived. While private
 * content is hidden, records and articles are not among them, whoever
 * provided them. */
export function providedSearchEntries(
  hidePrivate = false,
): AdminSearchResult[] {
  const rows = new Map<string, AdminSearchResult>();
  for (const row of [...sources.values()].flat())
    if (!(hidePrivate && PRIVATE_DOMAINS.has(row.domain)) && !rows.has(row.id))
      rows.set(row.id, row);
  return [...rows.values()];
}

/** For useSyncExternalStore: changes whenever a source does. */
export function subscribeSearchEntries(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const searchEntriesVersion = (): number => version;

/** What the open page reads private data with, when it is not the document's
 * shared session: the development samples, or a test's own. */
let readers: import("./search-sources").SearchReaders = {};
export const setSearchReaders = (next: typeof readers): void => {
  readers = next;
};

/** Reads the sources no open page has, for a search that is opening. */
export async function readSearchSources(wiki: boolean): Promise<void> {
  const sources = await import("./search-sources");
  await sources.readSearchSources({ ...readers, wiki });
}
