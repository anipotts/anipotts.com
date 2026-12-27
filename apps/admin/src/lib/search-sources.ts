import type { AdminSearchResult } from "../data/admin-search";
import { hasSearchSource, provideSearchEntries } from "./admin-search-index";
import type { DataFixture } from "./data-fixture-reader";
import type { OverviewContentSnapshot } from "./overview-inventory";
import type { PrivateReaderSession } from "./private-reader-client";
import {
  createFixtureWikiReader,
  createPrivateWikiReader,
  WIKI_KINDS,
  type WikiReader,
  type WikiSummary,
} from "./private-reader-wiki";
import { sessionPolicy, sharedPrivateSession } from "./private-session-store";
import {
  protectedAdminJson,
  watchProtectedSession,
} from "./protected-admin-json";
import { WIKI_KIND_ICONS } from "../components/wiki/kinds";
import { wikiHref } from "./wiki-routes";

/**
 * Reads what global search needs and the open page has not read: Content's
 * inventory and the wiki's article names. Search loads this file the first
 * time it opens, so no page pays for it. Everything stays in memory, and the
 * article names go when the private session does. Nothing typed is sent.
 */
export type SearchReaders = {
  /** Development only: the synthetic wiki. */
  fixture?: DataFixture;
  session?: PrivateReaderSession;
  fetch?: typeof fetch;
};

const LIMIT_MS = 10_000;
const reading = new Map<string, Promise<void>>();

/** One read of a source at a time. A failure is quiet and the next opening
 * tries again: the pages and whatever else arrived still work. */
function read(source: string, load: () => Promise<void>): Promise<void> {
  if (hasSearchSource(source)) return Promise.resolve();
  const under = reading.get(source);
  if (under) return under;
  const started = load()
    .catch(() => {})
    .finally(() => reading.delete(source));
  reading.set(source, started);
  return started;
}

export function wikiSearchEntries(
  articles: readonly WikiSummary[],
): AdminSearchResult[] {
  return articles.map((article) => ({
    id: `wiki:${article.slug}`,
    label: article.title,
    domain: "wiki",
    kind: WIKI_KINDS[article.kind].one,
    currentFact: article.description,
    source: "wiki",
    freshness: "current",
    href: wikiHref(article.slug),
    keywords: article.aliases,
    icon: WIKI_KIND_ICONS[article.kind],
  }));
}

async function readContent(fetcher?: typeof fetch) {
  const response = await protectedAdminJson(
    "/api/editorial/inventory",
    { signal: AbortSignal.timeout(LIMIT_MS) },
    fetcher,
  );
  if (!response.ok) return;
  const { searchEntries } = (await response.json()) as OverviewContentSnapshot;
  // A page may have provided its own, newer rows meanwhile.
  if (!hasSearchSource("content"))
    provideSearchEntries("content:search", searchEntries);
}

async function readWiki({ fixture, session, fetch: fetcher }: SearchReaders) {
  if (fixture) {
    if (!fixture.wiki) return;
    const { articles } = await createFixtureWikiReader(fixture.wiki).index();
    provideSearchEntries("wiki", wikiSearchEntries(articles));
    return;
  }
  const shared = session ?? sharedPrivateSession();
  // Signed out, or the page was left: search does not open it again.
  if (sessionPolicy(shared).endedByOwner) return;
  if (shared.getState().status !== "ready") await shared.start();
  if (shared.getState().status !== "ready") return;
  const reader: WikiReader = createPrivateWikiReader(shared, {
    fetch: fetcher,
  });
  const { articles } = await reader.index(AbortSignal.timeout(LIMIT_MS));
  if (shared.getState().status !== "ready") return;
  const withdraw = provideSearchEntries("wiki", wikiSearchEntries(articles));
  const stops: (() => void)[] = [];
  const end = () => {
    for (const stop of stops) stop();
    withdraw();
  };
  stops.push(
    shared.subscribe(() => shared.getState().status === "cleared" && end()),
    watchProtectedSession(end),
  );
}

export async function readSearchSources({
  wiki,
  ...readers
}: SearchReaders & {
  /** The wiki is served, and private content is not hidden. */
  wiki: boolean;
}): Promise<void> {
  await Promise.all([
    read("content", () => readContent(readers.fetch)),
    wiki ? read("wiki", () => readWiki(readers)) : undefined,
  ]);
}
