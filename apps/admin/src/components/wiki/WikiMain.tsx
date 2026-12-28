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

/** The articles something happened in last, each once. A year's own article
 * would only repeat the others. */
function Lately() {
  const { latest, bySlug } = useWiki();
  const articles = useMemo(
    () =>
      [...latest.values()]
        .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
        .map(({ slug }) => bySlug.get(slug)!)
        .filter(({ title }) => !/^\d{4}$/.test(title))
        .slice(0, LATELY),
    [latest, bySlug],
  );
  if (!articles.length) return null;
  return (
    <WorkspaceSection
      title="Happened lately"
      href={wikiSpecialHref("timeline")}
    >
      <ArticleTable label="Happened lately" articles={articles} happened />
    </WorkspaceSection>
  );
}

/** The wiki's first page: every article, narrowed by kind and by year. */
export function WikiMain() {
  const { articles, events, index, latest, list } = useWiki();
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
    const way = sort.direction === "asc" ? 1 : -1;
    // Articles without a date come last in either direction.
    const byDate =
      (dateOf: (slug: string) => string | undefined) =>
      (a: WikiSummary, b: WikiSummary) => {
        const [one, two] = [dateOf(a.slug), dateOf(b.slug)];
        if (one === two) return 0;
        if (!one) return way;
        if (!two) return -way;
        return one < two ? -1 : 1;
      };
    const order = {
      title: byTitle,
      when: byDate((slug) => spans.get(slug)?.from),
      links: (a: WikiSummary, b: WikiSummary) =>
        (links.get(a.slug) ?? 0) - (links.get(b.slug) ?? 0),
      latest: byDate((slug) => latest.get(slug)?.at),
    }[sort.key];
    return dated
      .filter(({ kind }) => !kinds.size || kinds.has(kind))
      .sort((a, b) => order(a, b) * way || byTitle(a, b));
  }, [articles, dated, events, kinds, latest, sort]);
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
