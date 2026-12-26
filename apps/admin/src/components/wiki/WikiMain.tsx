import React, { useEffect, useMemo, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { fold } from "../../lib/fold";
import {
  WIKI_KIND_LIST,
  WIKI_KINDS,
  type WikiEvent,
  type WikiKind,
  type WikiPage,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import {
  byDay,
  byLinks,
  categoriesOf,
  counted,
  easternDay,
  erasInOrder,
  eventYears,
  factsFor,
  featuredFor,
  leadOf,
  linkCounts,
  linkedLine,
  monthDay,
  nameOfSlug,
  onThisDay,
} from "../../lib/wiki-front";
import {
  wikiCategoryHref,
  wikiHref,
  wikiPortalHref,
  wikiSpecialHref,
} from "../../lib/wiki-routes";
import { parseWikiInline, wikiDate, wikiPlain } from "../../lib/wiki-text";
import {
  CELL_WIDTHS,
  DataTable,
  DefinitionList,
  Figure,
  HistoryList,
  RowTitle,
  StateNotice,
  WorkspaceSection,
} from "../workspace/Workspace";
import { useWiki, useWikiHead } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { LineOf, YearBars } from "./WikiDirectory";
import { ArticleTable, ChangeTable, LinkChips, LineCell } from "./WikiTable";
import { WikiLine, WikiLink, WikiNodes } from "./WikiText";
import "./main.css";

/** The day's article, with its opening read from the article itself. */
function Featured({ today }: { today: string }) {
  const { articles, reader, shows } = useWiki();
  const article = useMemo(
    () => featuredFor(articles, today),
    [articles, today],
  );
  const slug = article?.slug;
  const [page, setPage] = useState<WikiPage | null>(null);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!slug) return;
    const abort = new AbortController();
    setPage(null);
    setSettled(false);
    reader.page(slug, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return;
        setPage(found);
        setSettled(true);
      },
      // The title and description still make a card without the text.
      () => !abort.signal.aborted && setSettled(true),
    );
    return () => abort.abort();
  }, [reader, slug]);
  const lead = useMemo(() => (page ? leadOf(page.body) : []), [page]);
  const facts = useMemo(
    () =>
      (page?.infobox.flatMap(({ rows }) => rows) ?? [])
        .filter(({ value }) => {
          const { length } = wikiPlain(parseWikiInline(value));
          return length > 0 && length <= 90;
        })
        .slice(0, 4),
    [page],
  );
  if (!article) return null;
  const open = page && page.slug === slug && shows(page.tier);
  return (
    <WorkspaceSection title="Today's article">
      <div className="wiki-panel" aria-busy={!settled}>
        <div>
          <h3 className="wiki-subheading">
            <WikiLink slug={article.slug} preview={false}>
              {article.title}
            </WikiLink>
          </h3>
          <p className="wiki-main-about">{article.description}</p>
        </div>
        {open ? (
          <div className="wiki-main-lead">
            {lead.map((content, at) => (
              <p key={at}>
                <WikiNodes nodes={content} />
              </p>
            ))}
          </div>
        ) : (
          !settled && (
            <div className="wiki-main-lead-wait" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
          )
        )}
        {open && facts.length > 0 && (
          <DefinitionList
            label={`Facts about ${article.title}`}
            items={facts.map(({ label, value }) => [
              label,
              <WikiLine key={label} text={value} />,
            ])}
          />
        )}
      </div>
    </WorkspaceSection>
  );
}

const SHOWN_EVENTS = 6;

function EventLines({
  events,
  dated = false,
}: {
  events: readonly WikiEvent[];
  dated?: boolean;
}) {
  const { bySlug, shows } = useWiki();
  return (
    <div className="wiki-main-events" data-dated={dated || undefined}>
      <HistoryList
        label={dated ? "Events within a week of today" : "Events on this day"}
        items={events.map((event, at) => {
          const year = event.at.slice(0, 4);
          const article = bySlug.get(year);
          // A run of lines from one year names it once.
          const again = !dated && events[at - 1]?.at.startsWith(year);
          return {
            key: at,
            at: again ? (
              <span className="sr-only">{year}</span>
            ) : dated ? (
              <time dateTime={event.at}>{wikiDate(event.at)}</time>
            ) : article && shows(article.tier) ? (
              <WikiLink slug={year}>{year}</WikiLink>
            ) : (
              year
            ),
            value: <LineOf text={event.text} slug={event.slug} quiet={year} />,
          };
        })}
      />
    </div>
  );
}

function OnThisDay({ today }: { today: string }) {
  const { events } = useWiki();
  const [all, setAll] = useState(false);
  const found = useMemo(() => onThisDay(events, today), [events, today]);
  if (!found.today.length && !found.near.length) return null;
  const hidden = found.today.length - SHOWN_EVENTS;
  return (
    <WorkspaceSection
      title={found.today.length ? "On this day" : "Around this day"}
      meta={monthDay(today)}
    >
      <div className="wiki-panel">
        {found.today.length > 0 && (
          <EventLines
            events={all ? found.today : found.today.slice(0, SHOWN_EVENTS)}
          />
        )}
        {hidden > 0 && (
          <Button
            label={all ? "Show fewer" : `Show ${hidden} more`}
            size="sm"
            variant="ghost"
            aria-expanded={all}
            onClick={({ currentTarget }) => {
              const list = currentTarget.parentElement?.querySelector("ol");
              fold(list, () => setAll(!all), {
                leaving: all
                  ? ([...(list?.children ?? [])].slice(
                      SHOWN_EVENTS,
                    ) as HTMLElement[])
                  : [],
              });
            }}
          />
        )}
        {found.near.length > 0 && (
          <>
            {found.today.length > 0 && (
              <h3 className="wiki-subheading">Within a week of today</h3>
            )}
            <EventLines events={found.near} dated />
          </>
        )}
      </div>
    </WorkspaceSection>
  );
}

function DidYouKnow({ today }: { today: string }) {
  const { facts, bySlug } = useWiki();
  const picked = useMemo(() => factsFor(facts, today, 3), [facts, today]);
  if (!picked.length) return null;
  return (
    <WorkspaceSection title="Did you know">
      <ul className="wiki-panel wiki-main-know">
        {picked.map(({ text, slug }) => (
          <li key={`${slug} ${text}`}>
            <WikiLine
              text={
                linkedLine(text, slug, bySlug.get(slug)?.title ?? slug).text
              }
            />
          </li>
        ))}
      </ul>
    </WorkspaceSection>
  );
}

type KindRow = { kind: WikiKind; articles: WikiSummary[] };

function Portals() {
  const { articles } = useWiki();
  const portals = useMemo<KindRow[]>(() => {
    const order = [...articles].sort(byLinks(linkCounts(articles)));
    return WIKI_KIND_LIST.map((kind) => ({
      kind,
      articles: order.filter((article) => article.kind === kind),
    })).filter((portal) => portal.articles.length);
  }, [articles]);
  if (!portals.length) return null;
  return (
    <WorkspaceSection title="Browse by kind" href={wikiSpecialHref("all")}>
      <DataTable
        tableId="wiki-kinds"
        label="Kinds of article"
        noun={["kind", "kinds"]}
        rows={portals}
        rowKey="kind"
        columns={[
          {
            key: "kind",
            header: "Kind",
            render: ({ kind }) => (
              <RowTitle
                icon={WIKI_KIND_ICONS[kind]}
                kind="Kind"
                title={WIKI_KINDS[kind].label}
                href={wikiPortalHref(kind)}
              />
            ),
          },
          {
            key: "best",
            header: "Best connected",
            share: 0.7,
            compact: "detail",
            compactLabel: false,
            render: ({ articles: found }) => (
              <LineCell>
                {found.slice(0, 4).map((article, at) => (
                  <React.Fragment key={article.slug}>
                    {at > 0 && ", "}
                    <WikiLink slug={article.slug}>{article.title}</WikiLink>
                  </React.Fragment>
                ))}
              </LineCell>
            ),
          },
          {
            key: "articles",
            header: "Articles",
            width: CELL_WIDTHS.figure,
            numeric: true,
            compact: "trailing",
            compactLabel: false,
            render: ({ articles: found }) => <Figure value={found.length} />,
          },
        ]}
      />
    </WorkspaceSection>
  );
}

function Years() {
  const { articles, events, bySlug, shows } = useWiki();
  const years = useMemo(() => eventYears(events), [events]);
  const eras = useMemo(() => erasInOrder(articles, events), [articles, events]);
  if (!eras.length || years.length < 2) return null;
  const named = eras.filter(({ year }) => !year);
  return (
    <WorkspaceSection title="Year by year" href={wikiSpecialHref("timeline")}>
      <div className="wiki-panel">
        <YearBars
          years={years}
          href={(year) => {
            const article = bySlug.get(year);
            return article && shows(article.tier) ? wikiHref(year) : null;
          }}
        />
        {named.length > 0 && (
          <LinkChips
            label="Eras"
            items={named.map(({ article: { slug, title } }) => ({
              key: slug,
              href: wikiHref(slug),
              name: title,
            }))}
          />
        )}
      </div>
    </WorkspaceSection>
  );
}

function MostConnected() {
  const { articles } = useWiki();
  const top = useMemo(() => {
    const links = linkCounts(articles);
    return articles
      .filter(({ slug }) => links.get(slug))
      .sort(byLinks(links))
      .slice(0, 8);
  }, [articles]);
  if (!top.length) return null;
  return (
    <WorkspaceSection title="Most connected">
      <ArticleTable label="Most connected" articles={top} brief />
    </WorkspaceSection>
  );
}

function Recent({ today }: { today: string }) {
  const { index, bySlug, shows } = useWiki();
  const changes = useMemo(
    () =>
      byDay(
        index.recent
          .filter(({ slug }) => shows(bySlug.get(slug)!.tier))
          .slice(0, 8),
      ).flatMap((day) => day.changes),
    [index, bySlug, shows],
  );
  if (!changes.length) return null;
  return (
    <WorkspaceSection title="Recently changed" href={wikiSpecialHref("recent")}>
      <ChangeTable
        label="Recently changed"
        changes={changes}
        dayLabel={(day) => (day === today ? "Today" : monthDay(day))}
      />
    </WorkspaceSection>
  );
}

function Categories() {
  const { articles } = useWiki();
  const categories = useMemo(() => {
    const all = categoriesOf(articles);
    // The largest, back in A to Z order.
    const large = new Set(
      [...all]
        .sort((a, b) => b.articles.length - a.articles.length)
        .slice(0, 36),
    );
    return all.filter((category) => large.has(category));
  }, [articles]);
  if (!categories.length) return null;
  return (
    <WorkspaceSection title="Categories" href={wikiSpecialHref("categories")}>
      <LinkChips
        items={categories.map(({ id, name, articles: found }) => ({
          key: id,
          href: wikiCategoryHref(name),
          name,
          count: found.length,
          title: counted(found.length, "article"),
        }))}
      />
    </WorkspaceSection>
  );
}

function Wanted() {
  const { index } = useWiki();
  if (!index.wanted.length) return null;
  return (
    <WorkspaceSection title="Still to write">
      <LinkChips
        items={index.wanted.slice(0, 14).map(({ slug, count }) => ({
          key: slug,
          href: wikiHref(slug),
          name: nameOfSlug(slug),
          count,
          title: counted(count, "mention"),
          missing: true,
        }))}
      />
    </WorkspaceSection>
  );
}

/** The front page. A part with nothing to show leaves no gap behind. */
export function WikiMain() {
  const { articles, index } = useWiki();
  const [today] = useState(() => easternDay(new Date()));
  const { stats } = index;
  useWikiHead({
    title: "Wiki",
    count: stats.articles,
    meta: `${counted(stats.words, "word")}, ${counted(stats.links, "link")}, ${counted(stats.references, "reference")}`,
  });
  return (
    <div className="wiki-main">
      {articles.length === 0 && (
        <StateNotice kind="empty" title="No articles yet" />
      )}
      <div className="wiki-main-opening">
        <Featured today={today} />
        <OnThisDay today={today} />
      </div>
      <DidYouKnow today={today} />
      <Portals />
      <Years />
      <MostConnected />
      <Recent today={today} />
      <Categories />
      <Wanted />
    </div>
  );
}
