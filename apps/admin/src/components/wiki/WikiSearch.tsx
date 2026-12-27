import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ArrowClockwiseIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { type WikiHit, type WikiKind } from "../../lib/private-reader-wiki";
import { eventSpans } from "../../lib/wiki-front";
import { onHandedSearch, takeSearch } from "../../lib/search-handoff";
import { wikiHref, wikiSpecialHref } from "../../lib/wiki-routes";
import {
  connectWikiResults,
  countWikiKinds,
  matchWikiEvents,
  matchWikiTitles,
  mergeWikiResults,
  wikiKeywords,
  wikiTitleIndex,
  type WikiResult,
} from "../../lib/wiki-search";
import { wikiDate, wikiSlug } from "../../lib/wiki-text";
import {
  CELL_WIDTHS,
  DataTable,
  HistoryList,
  StateNotice,
  WorkspaceSection,
} from "../workspace/Workspace";
import { useWiki, useWikiHead } from "./context";
import { WikiCombobox, WikiMarks } from "./WikiCombobox";
import { LineOf } from "./WikiDirectory";
import { WikiKindChips } from "./WikiKindChips";
import { ArticleTitle, yearsOf } from "./WikiTable";
import { WikiLink } from "./WikiText";
import "./search.css";

/**
 * What is typed (`text`) and what the search page answers (`query`). They live
 * here, in this document's memory only: a search's words never reach the URL
 * or the browser's storage. On the search page the two are the same.
 */
type Search = { text: string; query: string; onPage: boolean };
let search: Search = { text: "", query: "", onPage: false };
const listeners = new Set<() => void>();
function setSearch(next: Partial<Search>) {
  search = { ...search, ...next };
  if (search.onPage) search.query = search.text;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => search;
const useSearch = () => useSyncExternalStore(subscribe, read, read);

const TYPES =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]';

/** The search field in the bar of every page. */
export function WikiSearchBox({ wide = false }: { wide?: boolean }) {
  const { articles, navigate } = useWiki();
  const { text, onPage } = useSearch();
  const index = useMemo(() => wikiTitleIndex(articles), [articles]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (event.target instanceof Element && event.target.closest(TYPES))
      )
        return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", focus);
    return () => {
      document.removeEventListener("keydown", focus);
      // Leaving the wiki, or a session that ended, forgets the search.
      search = { text: "", query: "", onPage: false };
    };
  }, []);
  return (
    <div className="wiki-search-slot" role="search" aria-label="Wiki">
      <WikiCombobox
        label="Search the wiki"
        placeholder={
          wide
            ? "Search people, places, projects or anything that happened"
            : "Search the wiki"
        }
        shortcut="/"
        index={index}
        value={text}
        inputRef={input}
        // The page below already lists what a menu would.
        suggests={!onPage}
        onValue={(value) => setSearch({ text: value })}
        onPick={(article) => {
          setSearch({ text: "" });
          input.current?.blur();
          navigate(wikiHref(article.slug));
        }}
        onSubmit={() => {
          if (onPage) return;
          setSearch({ query: text });
          navigate(wikiSpecialHref("search"));
        }}
        submitLabel={
          <>
            Search all text for <strong>{text.trim()}</strong>
          </>
        }
      />
    </div>
  );
}

type Found = { query: string; hits: WikiHit[]; failed: boolean };
const PAGE = 40;

/** The reader's answer to a query, once typing pauses. The last answer stays
 * until the next one arrives. */
function useHits(query: string, attempt: number) {
  const { reader } = useWiki();
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (!query) {
      setFound(null);
      return;
    }
    const abort = new AbortController();
    const wait = window.setTimeout(() => {
      reader.search(query, abort.signal).then(
        (hits) =>
          !abort.signal.aborted && setFound({ query, hits, failed: false }),
        () =>
          !abort.signal.aborted && setFound({ query, hits: [], failed: true }),
      );
    }, 220);
    return () => {
      window.clearTimeout(wait);
      abort.abort();
    };
  }, [reader, query, attempt]);
  return found;
}

/** Why an article is here: the line that matched, else what it is. */
function Why({ result, query }: { result: WikiResult; query: string }) {
  const { article, alias, passages } = result;
  const [passage] = passages;
  return (
    <span className="wiki-search-why">
      {passage?.section && (
        <>
          <WikiLink
            slug={article.slug}
            anchor={wikiSlug(passage.section) || null}
            preview={false}
          >
            {passage.section}
          </WikiLink>{" "}
        </>
      )}
      {!passage && alias && (
        <>
          Also called <WikiMarks text={alias} query={query} />.{" "}
        </>
      )}
      <WikiMarks text={passage?.snippet ?? article.description} query={query} />
    </span>
  );
}

function Results({
  results,
  query,
  busy,
}: {
  results: readonly WikiResult[];
  query: string;
  busy: boolean;
}) {
  const { events } = useWiki();
  const spans = useMemo(() => eventSpans(events), [events]);
  return (
    <VStack className="wiki-search-results" aria-busy={busy || undefined}>
      <DataTable
        tableId="wiki-search"
        label="Best matches"
        noun={["article", "articles"]}
        rows={results.map((result) => ({
          ...result,
          slug: result.article.slug,
        }))}
        rowKey="slug"
        phoneDetails
        columns={[
          {
            key: "article",
            header: "Article",
            render: (result) => (
              <ArticleTitle
                article={result.article}
                mobile={<Why result={result} query={query} />}
              />
            ),
          },
          {
            key: "why",
            header: "Why it matches",
            share: 0.68,
            min: 280,
            offPhone: true,
            priority: 2,
            render: (result) => <Why result={result} query={query} />,
          },
          {
            key: "when",
            header: "When",
            width: CELL_WIDTHS.time,
            priority: 3,
            render: ({ slug }) => (
              <span className="wiki-cell-line">{yearsOf(spans.get(slug))}</span>
            ),
          },
        ]}
      />
    </VStack>
  );
}

/** Dated events that name what was asked. */
function Moments({ query }: { query: string }) {
  const { events } = useWiki();
  const found = useMemo(() => matchWikiEvents(events, query), [events, query]);
  if (!found.length) return null;
  return (
    <WorkspaceSection title="When it happened">
      <VStack className="wiki-panel">
        <HistoryList
          label="When it happened"
          items={found.map((event, at) => ({
            key: at,
            at: <time dateTime={event.at}>{wikiDate(event.at)}</time>,
            value: <LineOf text={event.text} slug={event.slug} />,
          }))}
        />
      </VStack>
    </WorkspaceSection>
  );
}

/** How many of the first results the connections are read from. */
const CONNECTED = 12;

/** The people, places and projects the results share. */
function Shared({ results }: { results: readonly WikiResult[] }) {
  const { articles } = useWiki();
  const top = results.slice(0, CONNECTED);
  const shared = connectWikiResults(
    top.map(({ article }) => article),
    articles,
  );
  if (!shared.length) return null;
  return (
    <WorkspaceSection title="What connects them">
      <DataTable
        tableId="wiki-shared"
        label="What connects them"
        noun={["article", "articles"]}
        rows={shared.map((one) => ({ ...one, slug: one.article.slug }))}
        rowKey="slug"
        columns={[
          {
            key: "article",
            header: "Article",
            render: ({ article }) => <ArticleTitle article={article} />,
          },
          {
            key: "count",
            header: "In",
            width: CELL_WIDTHS.figure,
            numeric: true,
            render: ({ count }) => `${count} of ${top.length}`,
          },
        ]}
      />
    </WorkspaceSection>
  );
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** Full text search. Its field is the one in the bar. */
export function WikiSearch() {
  const { articles, bySlug, revealed } = useWiki();
  const query = useSearch().query.trim().slice(0, 200).trim();
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<WikiKind>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    // Words from global search win over the wiki's own last search.
    setSearch({ onPage: true, text: takeSearch("wiki") || search.query });
    const stop = onHandedSearch("wiki", (text) => setSearch({ text }));
    return () => {
      stop();
      search = { ...search, onPage: false };
      setSearch({ text: "" });
    };
  }, []);
  useEffect(() => setLimit(PAGE), [query, picked]);
  const words = useMemo(() => wikiKeywords(query), [query]);
  const found = useHits(words, attempt);
  const index = useMemo(() => wikiTitleIndex(articles), [articles]);
  const titles = useMemo(() => {
    const typed = matchWikiTitles(index, query);
    return typed.length ? typed : matchWikiTitles(index, words);
  }, [index, query, words]);
  const { results, hidden } = useMemo(
    () => mergeWikiResults(titles, found?.hits ?? [], bySlug, revealed),
    [titles, found, bySlug, revealed],
  );
  const counts = useMemo(
    () => countWikiKinds(results.map(({ article }) => article)),
    [results],
  );
  const shown = picked.size
    ? results.filter(({ article }) => picked.has(article.kind))
    : results;
  const busy = Boolean(query) && found?.query !== words;
  const failed = !busy && Boolean(found?.failed);
  const retry = (
    <Button
      label="Try again"
      size="sm"
      variant="secondary"
      icon={<ArrowClockwiseIcon weight="regular" aria-hidden="true" />}
      onClick={() => setAttempt((n) => n + 1)}
    />
  );
  const answered = Boolean(query) && !busy;
  useWikiHead({
    title: "Search",
    count: answered ? shown.length : undefined,
  });
  return (
    <div className="wiki-search-page">
      <p className="sr-only" role="status">
        {query ? (busy ? "Searching" : plural(shown.length, "article")) : ""}
      </p>
      {!query && (
        <StateNotice
          kind="empty"
          icon={MagnifyingGlassIcon}
          title="Type above to search every article"
          description="Titles, other names and the full text all count."
        />
      )}
      {query && results.length > 0 && (
        <WikiKindChips
          label="Kinds"
          counts={counts}
          picked={picked}
          onPicked={setPicked}
        />
      )}
      {query && failed && results.length > 0 && (
        <div className="wiki-search-note" role="alert">
          <p>The full text did not answer. These matches are titles only.</p>
          {retry}
        </div>
      )}
      {query && hidden > 0 && !busy && (
        <div className="wiki-search-note">
          <LockSimpleIcon weight="regular" aria-hidden="true" />
          <p>{plural(hidden, "match", "matches")} in private text hidden</p>
        </div>
      )}
      {query && (shown.length > 0 || !busy) && (
        <VStack gap={6} className="wiki-search-answer">
          <VStack gap={6} className="wiki-search-main">
            {shown.length > 0 && (
              <Results
                results={shown.slice(0, limit)}
                query={words}
                busy={busy}
              />
            )}
            {shown.length > limit && (
              <Button
                label={`Show ${Math.min(PAGE, shown.length - limit)} more`}
                variant="secondary"
                onClick={() => setLimit(limit + PAGE)}
              />
            )}
            <Moments query={words} />
          </VStack>
          <Shared results={shown} />
        </VStack>
      )}
      {query && !busy && failed && !results.length && (
        <StateNotice
          kind="error"
          title="Search did not answer"
          action={retry}
        />
      )}
      {query && !busy && !failed && !shown.length && (
        <StateNotice
          kind="empty"
          title={results.length ? "Nothing of this kind" : "No article matches"}
          description={
            results.length ? undefined : "Try fewer words, or part of a name."
          }
        />
      )}
    </div>
  );
}
