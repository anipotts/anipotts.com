import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@astryxdesign/core/Button";
import {
  ArrowClockwiseIcon,
  EyeIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import {
  WIKI_KINDS,
  type WikiHit,
  type WikiKind,
} from "../../lib/private-reader-wiki";
import { wikiHref, wikiSpecialHref } from "../../lib/wiki-routes";
import {
  countWikiKinds,
  matchWikiTitles,
  mergeWikiResults,
  wikiTitleIndex,
  type WikiResult,
} from "../../lib/wiki-search";
import { wikiSlug } from "../../lib/wiki-text";
import { StateNotice } from "../workspace/Workspace";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { WikiCombobox, WikiMarks } from "./WikiCombobox";
import { WikiKindChips } from "./WikiKindChips";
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
export function WikiSearchBox() {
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
        placeholder="Search the wiki"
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

function Result({
  result: { article, alias, passages },
  query,
}: {
  result: WikiResult;
  query: string;
}) {
  const Glyph = WIKI_KIND_ICONS[article.kind];
  return (
    <li className="wiki-search-result">
      <h2>
        <WikiLink slug={article.slug} preview={false}>
          <WikiMarks text={article.title} query={query} />
        </WikiLink>
      </h2>
      <p className="wiki-search-meta">
        <Glyph weight="regular" aria-hidden="true" />
        {WIKI_KINDS[article.kind].one}
        <span>{article.words.toLocaleString("en-US")} words</span>
        {alias && (
          <span>
            Also called <WikiMarks text={alias} query={query} />
          </span>
        )}
      </p>
      <p className="wiki-search-about">
        <WikiMarks text={article.description} query={query} />
      </p>
      {passages.length > 0 && (
        <ul className="wiki-search-passages">
          {passages.map(({ section, snippet }) => (
            <li key={snippet}>
              {section && (
                <WikiLink
                  slug={article.slug}
                  anchor={wikiSlug(section) || null}
                  preview={false}
                >
                  {section}
                </WikiLink>
              )}
              <p>
                <WikiMarks text={snippet} query={query} />
              </p>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** Full text search. Its field is the one in the bar. */
export function WikiSearch() {
  const { articles, bySlug, revealed, setRevealed } = useWiki();
  const query = useSearch().query.trim().slice(0, 200).trim();
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<WikiKind>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    setSearch({ onPage: true, text: search.query });
    return () => {
      search = { ...search, onPage: false };
      setSearch({ text: "" });
    };
  }, []);
  useEffect(() => setLimit(PAGE), [query, picked]);
  const found = useHits(query, attempt);
  const index = useMemo(() => wikiTitleIndex(articles), [articles]);
  const titles = useMemo(() => matchWikiTitles(index, query), [index, query]);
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
  const busy = Boolean(query) && found?.query !== query;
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
  return (
    <div className="wiki-search-page">
      <header>
        <h1 className="wiki-title">
          {query ? (
            <>
              Results for <em>{query}</em>
            </>
          ) : (
            "Search"
          )}
        </h1>
        <p className="wiki-search-count" role="status">
          {query ? (busy ? "Searching" : plural(shown.length, "article")) : ""}
        </p>
      </header>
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
          <p>
            {plural(hidden, "match", "matches")} in private text{" "}
            {hidden === 1 ? "is" : "are"} covered.
          </p>
          <Button
            label="Show private"
            size="sm"
            variant="secondary"
            icon={<EyeIcon weight="regular" aria-hidden="true" />}
            onClick={() => setRevealed(true)}
          />
        </div>
      )}
      {query && shown.length > 0 && (
        <ol className="wiki-search-results" aria-busy={busy || undefined}>
          {shown.slice(0, limit).map((result) => (
            <Result key={result.article.slug} result={result} query={query} />
          ))}
        </ol>
      )}
      {shown.length > limit && (
        <div>
          <Button
            label={`Show ${Math.min(PAGE, shown.length - limit)} more`}
            variant="secondary"
            onClick={() => setLimit(limit + PAGE)}
          />
        </div>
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
