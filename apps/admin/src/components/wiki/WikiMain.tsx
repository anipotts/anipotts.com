import React, { useEffect, useMemo, useState } from "react";
import type { WikiSummary } from "../../lib/private-reader-wiki";
import {
  byTitle,
  counted,
  eventSpans,
  eventYears,
  linkCounts,
} from "../../lib/wiki-front";
import { wikiSpecialHref } from "../../lib/wiki-routes";
import { countWikiKinds } from "../../lib/wiki-search";
import { StateNotice, WorkspaceSection } from "../workspace/Workspace";
import { useWiki, useWikiHead, type WikiList } from "./context";
import { LeftOut, LetterIndex, YearBars } from "./WikiDirectory";
import { WikiKindChips } from "./WikiKindChips";
import { ArticleTable } from "./WikiTable";
import "./main.css";

const LATELY = 5;

/** The articles changed last, each once. */
function Lately() {
  const { index, bySlug, shows } = useWiki();
  const changed = useMemo(() => {
    const slugs = new Set(index.recent.map(({ slug }) => slug));
    return [...slugs]
      .map((slug) => bySlug.get(slug)!)
      .filter(({ tier }) => shows(tier))
      .slice(0, LATELY);
  }, [index, bySlug, shows]);
  if (!changed.length) return null;
  return (
    <WorkspaceSection title="Changed lately" href={wikiSpecialHref("recent")}>
      <ArticleTable label="Changed lately" articles={changed} />
    </WorkspaceSection>
  );
}

/** The wiki's first page: every article, narrowed by kind and by year. */
export function WikiMain() {
  const { articles, events, index, list } = useWiki();
  const [{ kinds, year: picked, sort }, setList] = useState<WikiList>(
    list.current,
  );
  const change = (next: Partial<WikiList>) =>
    setList((now) => ({ ...now, ...next }));
  // An article opened from here comes back to the same list.
  useEffect(() => {
    list.current = { kinds, year: picked, sort };
  }, [list, kinds, picked, sort]);
  const years = useMemo(() => eventYears(events), [events]);
  // Hiding private articles can take a year's events, and the bar that would
  // clear it, off the page. The year narrows the list only while it is there.
  const year =
    years.length > 1 &&
    years.some((one) => one.year === picked && one.count > 0)
      ? picked
      : null;
  const inYear = useMemo(
    () =>
      year &&
      new Set(
        events.filter(({ at }) => at.startsWith(year)).map(({ slug }) => slug),
      ),
    [events, year],
  );
  const dated = useMemo(
    () =>
      inYear
        ? articles.filter(
            ({ slug, title }) => inYear.has(slug) || title === year,
          )
        : articles,
    [articles, inYear, year],
  );
  const counts = useMemo(() => countWikiKinds(dated), [dated]);
  const shown = useMemo(() => {
    const links = linkCounts(articles);
    const spans = eventSpans(events);
    const last = (article: WikiSummary) => spans.get(article.slug)?.to ?? "";
    const order = {
      title: byTitle,
      when: (a: WikiSummary, b: WikiSummary) =>
        last(a) < last(b) ? -1 : last(a) > last(b) ? 1 : 0,
      links: (a: WikiSummary, b: WikiSummary) =>
        (links.get(a.slug) ?? 0) - (links.get(b.slug) ?? 0),
      updated: (a: WikiSummary, b: WikiSummary) =>
        Date.parse(a.updatedAt) - Date.parse(b.updatedAt),
    }[sort.key];
    const way = sort.direction === "asc" ? 1 : -1;
    return dated
      .filter(({ kind }) => !kinds.size || kinds.has(kind))
      .sort((a, b) => order(a, b) * way || byTitle(a, b));
  }, [articles, dated, events, kinds, sort]);
  const filtered = kinds.size > 0 || year !== null;
  const of = `of ${counted(articles.length, "article")}`;
  useWikiHead({
    title: "Wiki",
    count: shown.length,
    noun: filtered ? [of, of] : undefined,
  });
  const table = {
    sort,
    onSortChange: (next: WikiList["sort"]) => change({ sort: next }),
    label: "All articles",
    articles: shown,
  };
  if (!index.articles.length)
    return <StateNotice kind="empty" title="No articles yet" />;
  return (
    <div className="wiki-dir wiki-main">
      <WikiKindChips
        label="Kind of article"
        counts={counts}
        picked={kinds}
        onPicked={(next) => change({ kinds: next })}
      />
      {years.length > 1 && (
        <YearBars
          years={years}
          selected={year ?? undefined}
          onSelect={(next) => change({ year: next === year ? null : next })}
        />
      )}
      {!filtered && <Lately />}
      {shown.length === 0 ? (
        <StateNotice kind="empty" title="No article matches both filters" />
      ) : (
        <WorkspaceSection
          title={year ? `Articles from ${year}` : "All articles"}
        >
          {sort.key === "title" && sort.direction === "asc" ? (
            <LetterIndex {...table} bar={shown.length > 60} />
          ) : (
            <ArticleTable {...table} />
          )}
        </WorkspaceSection>
      )}
      <LeftOut count={index.articles.length - articles.length} />
    </div>
  );
}
