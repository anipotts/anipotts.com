import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { ArrowRightIcon } from "@phosphor-icons/react";
import {
  WIKI_KIND_LIST,
  WIKI_KINDS,
  type WikiEvent,
  type WikiPage,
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
  longDay,
  monthDay,
  nameOfSlug,
  onThisDay,
  startHere,
} from "../../lib/wiki-front";
import {
  wikiCategoryHref,
  wikiHref,
  wikiPortalHref,
  wikiSpecialHref,
} from "../../lib/wiki-routes";
import { parseWikiInline, wikiPlain } from "../../lib/wiki-text";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { Change, LineOf, YearBars, shareOf } from "./WikiDirectory";
import { WikiLine, WikiLink, WikiNodes } from "./WikiText";
import "./main.css";

function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="wiki-main-more" href={href}>
      {children}
      <ArrowRightIcon weight="regular" aria-hidden="true" />
    </a>
  );
}

function Section({
  id,
  title,
  more,
  className = "",
  children,
}: {
  id: string;
  title: string;
  more?: { href: string; label: string };
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`wiki-main-section ${className}`}
      aria-labelledby={`wiki-main-${id}`}
    >
      <header className="wiki-main-section-head">
        <h2 className="wiki-heading" id={`wiki-main-${id}`}>
          {title}
        </h2>
        {more && <More href={more.href}>{more.label}</More>}
      </header>
      {children}
    </section>
  );
}

function Masthead({ today }: { today: string }) {
  const { index, articles } = useWiki();
  const { stats } = index;
  const start = useMemo(
    () => startHere(articles, linkCounts(articles)),
    [articles],
  );
  const figure = (value: number) => (
    <strong>{value.toLocaleString("en-US")}</strong>
  );
  return (
    <header className="wiki-main-masthead">
      <h1 className="wiki-title wiki-main-name">Wiki</h1>
      <div className="wiki-main-about">
        <p className="wiki-main-date">
          <time dateTime={today}>{longDay(today)}</time>
        </p>
        <p className="wiki-main-figures">
          {figure(stats.articles)}{" "}
          {stats.articles === 1 ? "article" : "articles"} and{" "}
          {figure(stats.words)} words, joined by {figure(stats.links)}{" "}
          {stats.links === 1 ? "link" : "links"} and backed by{" "}
          {figure(stats.references)}{" "}
          {stats.references === 1 ? "reference" : "references"}.
        </p>
        {start.length > 1 && (
          <p className="wiki-main-start">
            Start with{" "}
            {start.map((article, at) => (
              <React.Fragment key={article.slug}>
                {at > 0 && (at === start.length - 1 ? " or " : ", ")}
                <WikiLink slug={article.slug}>{article.title}</WikiLink>
              </React.Fragment>
            ))}
            .
          </p>
        )}
      </div>
    </header>
  );
}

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
    <section
      className="wiki-panel wiki-main-featured"
      aria-labelledby="wiki-main-featured"
      aria-busy={!settled}
    >
      <p className="wiki-main-kicker">Today's article</p>
      <h2 className="wiki-main-featured-title" id="wiki-main-featured">
        <a href={wikiHref(article.slug)}>{article.title}</a>
      </h2>
      <p className="wiki-main-featured-description">{article.description}</p>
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
        <dl className="wiki-main-facts">
          {facts.map(({ label, value }, at) => (
            <div key={at}>
              <dt>{label}</dt>
              <dd>
                <WikiLine text={value} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <More href={wikiHref(article.slug)}>Read the article</More>
    </section>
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
    <ul className="wiki-main-events">
      {events.map((event, at) => {
        const year = event.at.slice(0, 4);
        const article = bySlug.get(year);
        // A run of lines from one year names it once.
        const again = !dated && events[at - 1]?.at.startsWith(year);
        return (
          <li key={at}>
            <span className="wiki-main-event-year">
              {again ? (
                <span className="sr-only">{year}</span>
              ) : article && shows(article.tier) ? (
                <WikiLink slug={year}>{year}</WikiLink>
              ) : (
                year
              )}
              {dated && <small>{monthDay(event.at)}</small>}
            </span>
            <LineOf text={event.text} slug={event.slug} quiet={year} />
          </li>
        );
      })}
    </ul>
  );
}

function OnThisDay({ today }: { today: string }) {
  const { events } = useWiki();
  const [all, setAll] = useState(false);
  const found = useMemo(() => onThisDay(events, today), [events, today]);
  if (!found.today.length && !found.near.length) return null;
  const [month, day] = monthDay(today).split(" ");
  const hidden = found.today.length - SHOWN_EVENTS;
  return (
    <section className="wiki-main-day" aria-labelledby="wiki-main-day">
      <header>
        <p className="wiki-main-numeral" aria-hidden="true">
          {day}
        </p>
        <div>
          <p className="wiki-main-kicker">{month}</p>
          <h2 className="wiki-heading" id="wiki-main-day">
            {found.today.length ? "On this day" : "Around this day"}
          </h2>
        </div>
      </header>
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
          onClick={() => setAll(!all)}
        />
      )}
      {found.near.length > 0 && (
        <>
          {found.today.length > 0 && (
            <h3 className="wiki-main-near">Within a week of today</h3>
          )}
          <EventLines events={found.near} dated />
        </>
      )}
    </section>
  );
}

function DidYouKnow({ today }: { today: string }) {
  const { facts, bySlug } = useWiki();
  const picked = useMemo(() => factsFor(facts, today, 3), [facts, today]);
  if (!picked.length) return null;
  return (
    <section
      className="wiki-main-know"
      aria-labelledby="wiki-main-know"
      data-count={picked.length}
    >
      <h2 className="wiki-main-know-title" id="wiki-main-know">
        Did you know
      </h2>
      <ul>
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
    </section>
  );
}

function Portals() {
  const { articles } = useWiki();
  const portals = useMemo(() => {
    const order = [...articles].sort(byLinks(linkCounts(articles)));
    return WIKI_KIND_LIST.map((kind) => ({
      kind,
      articles: order.filter((article) => article.kind === kind),
    })).filter((portal) => portal.articles.length);
  }, [articles]);
  if (!portals.length) return null;
  return (
    <Section
      id="portals"
      title="Browse the shelves"
      more={{ href: wikiSpecialHref("all"), label: "All articles" }}
    >
      <ul className="wiki-main-portals">
        {portals.map(({ kind, articles: found }) => {
          const Glyph = WIKI_KIND_ICONS[kind];
          return (
            <li key={kind}>
              <a className="wiki-main-portal" href={wikiPortalHref(kind)}>
                <Glyph weight="regular" aria-hidden="true" />
                <span>{WIKI_KINDS[kind].label}</span>
                <small aria-label={counted(found.length, "article")}>
                  {found.length}
                </small>
              </a>
              <p>
                {found.slice(0, 4).map((article, at) => (
                  <React.Fragment key={article.slug}>
                    {at > 0 && ", "}
                    <WikiLink slug={article.slug}>{article.title}</WikiLink>
                  </React.Fragment>
                ))}
              </p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Years() {
  const { articles, events, bySlug, shows } = useWiki();
  const years = useMemo(() => eventYears(events), [events]);
  const eras = useMemo(() => erasInOrder(articles, events), [articles, events]);
  if (!eras.length || years.length < 2) return null;
  const named = eras.filter(({ year }) => !year);
  return (
    <Section
      id="years"
      title="Year by year"
      more={{ href: wikiSpecialHref("timeline"), label: "Timeline" }}
    >
      <YearBars
        years={years}
        href={(year) => {
          const article = bySlug.get(year);
          return article && shows(article.tier) ? wikiHref(year) : null;
        }}
      />
      {named.length > 0 && (
        <p className="wiki-main-eras">
          {named.map(({ article }) => (
            <WikiLink key={article.slug} slug={article.slug}>
              {article.title}
            </WikiLink>
          ))}
        </p>
      )}
    </Section>
  );
}

function MostConnected() {
  const { articles } = useWiki();
  const [counts, top] = useMemo(() => {
    const found = linkCounts(articles);
    return [
      found,
      articles
        .filter(({ slug }) => found.get(slug))
        .sort(byLinks(found))
        .slice(0, 8),
    ];
  }, [articles]);
  if (!top.length) return null;
  return (
    <Section id="connected" title="Most connected">
      <ol className="wiki-main-connected">
        {top.map((article) => (
          <li key={article.slug}>
            <div>
              <WikiLink slug={article.slug}>{article.title}</WikiLink>
              <p>{article.description}</p>
            </div>
            <span
              className="wiki-main-connected-count"
              title={`${counted(counts.get(article.slug)!, "article")} link here`}
            >
              {counts.get(article.slug)}
              <span className="sr-only"> articles link here</span>
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Recent({ today }: { today: string }) {
  const { index, bySlug, shows } = useWiki();
  const days = useMemo(
    () =>
      byDay(
        index.recent
          .filter(({ slug }) => shows(bySlug.get(slug)!.tier))
          .slice(0, 9),
      ),
    [index, bySlug, shows],
  );
  if (!days.length) return null;
  return (
    <Section
      id="recent"
      title="Recently changed"
      more={{ href: wikiSpecialHref("recent"), label: "All changes" }}
    >
      <div className="wiki-main-recent">
        {days.map(({ day, changes }) => (
          <div key={day}>
            <h3>{day === today ? "Today" : monthDay(day)}</h3>
            <ul>
              {changes.map((change) => (
                <Change key={`${change.slug} ${change.at}`} change={change} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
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
  const sizes = categories.map((category) => category.articles.length);
  return (
    <Section
      id="categories"
      title="Categories"
      more={{ href: wikiSpecialHref("categories"), label: "All categories" }}
    >
      <ul className="wiki-main-cloud">
        {categories.map((category) => (
          <li
            key={category.id}
            style={
              {
                "--share": shareOf(category.articles.length, sizes),
              } as React.CSSProperties
            }
          >
            <a href={wikiCategoryHref(category.name)}>
              {category.name}
              <small aria-label={counted(category.articles.length, "article")}>
                {category.articles.length}
              </small>
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Wanted() {
  const { index } = useWiki();
  if (!index.wanted.length) return null;
  return (
    <Section id="wanted" title="Still to write">
      <ul className="wiki-main-wanted">
        {index.wanted.slice(0, 14).map(({ slug, count }) => (
          <li key={slug}>
            <WikiLink slug={slug}>{nameOfSlug(slug)}</WikiLink>
            <small>{counted(count, "mention")}</small>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** The front page. A part with nothing to show leaves no gap behind. */
export function WikiMain() {
  const { articles } = useWiki();
  const [today] = useState(() => easternDay(new Date()));
  return (
    <div className="wiki-main">
      <Masthead today={today} />
      {articles.length === 0 && <p>No articles yet.</p>}
      <div className="wiki-main-opening">
        <Featured today={today} />
        <OnThisDay today={today} />
      </div>
      <DidYouKnow today={today} />
      <Portals />
      <Years />
      <div className="wiki-main-pair">
        <MostConnected />
        <Recent today={today} />
      </div>
      <div className="wiki-main-pair wiki-main-pair-end">
        <Categories />
        <Wanted />
      </div>
    </div>
  );
}
