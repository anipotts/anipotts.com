import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Button } from "@astryxdesign/core/Button";
import { TagSimpleIcon } from "@phosphor-icons/react";
import { fold } from "../../lib/fold";
import {
  WIKI_KIND_LIST,
  WIKI_KINDS,
  type WikiEvent,
  type WikiKind,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import {
  byDay,
  byLetter,
  byLinks,
  byTitle,
  categoriesOf,
  counted,
  easternDay,
  erasInOrder,
  eventSpans,
  eventYears,
  LETTERS,
  linkCounts,
  linkedLine,
  monthDay,
  relatedCategories,
  weekdayOf,
  yearPoint,
} from "../../lib/wiki-front";
import {
  wikiCategoryHref,
  wikiPortalHref,
  wikiSpecialHref,
} from "../../lib/wiki-routes";
import { wikiDate, wikiSlug } from "../../lib/wiki-text";
import { countWikiKinds } from "../../lib/wiki-search";
import {
  CELL_WIDTHS,
  DataTable,
  Figure,
  HistoryList,
  RowTitle,
  StateNotice,
  WorkspaceSection,
} from "../workspace/Workspace";
import { useWiki, useWikiHead } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { WikiKindChips } from "./WikiKindChips";
import {
  ArticleTable,
  ArticleTitle,
  ChangeTable,
  LinkChips,
  LineCell,
  type ArticleSort,
} from "./WikiTable";
import { WikiLine, WikiLink } from "./WikiText";
import "./directory.css";

/** A line about an article that always leads to it: its name is linked where
 * the line says it, and follows where it does not. */
export function LineOf({
  text,
  slug,
  quiet,
}: {
  text: string;
  slug: string;
  /** A title the page already shows beside the line. */
  quiet?: string;
}) {
  const { bySlug } = useWiki();
  const title = bySlug.get(slug)?.title ?? slug;
  const line = linkedLine(text, slug, title);
  return (
    <span className="wiki-dir-line">
      <WikiLine text={line.text} />
      {!line.named && title !== quiet && (
        <span className="wiki-dir-line-from">
          {" "}
          <WikiLink slug={slug}>{title}</WikiLink>
        </span>
      )}
    </span>
  );
}

/** Events in each year as a row of bars. A bar opens the year's article with
 * `href`, or picks the year with `onSelect`. */
export function YearBars({
  years,
  href,
  selected,
  onSelect,
}: {
  years: readonly { year: string; count: number }[];
  href?: (year: string) => string | null;
  selected?: string;
  onSelect?: (year: string) => void;
}) {
  const most = Math.max(...years.map(({ count }) => count), 1);
  return (
    <ol
      className="wiki-dir-bars"
      style={{ "--years": years.length } as CSSProperties}
    >
      {years.map(({ year, count }, at) => {
        const name = `${year}, ${counted(count, "event")}`;
        const link = href?.(year);
        const bar = (
          <>
            <span
              className="wiki-dir-bar"
              style={{ "--share": count / most } as CSSProperties}
            />
            <span
              className="wiki-dir-bar-year"
              // Labels thin out from the latest year where bars are narrow.
              data-step={(years.length - 1 - at) % 4 === 0 || undefined}
            >
              {year}
            </span>
          </>
        );
        return (
          <li key={year}>
            {link ? (
              <a href={link} aria-label={name} title={name}>
                {bar}
              </a>
            ) : onSelect && count > 0 ? (
              <button
                type="button"
                aria-label={name}
                title={name}
                aria-pressed={selected === year}
                onClick={() => onSelect(year)}
              >
                {bar}
              </button>
            ) : (
              <span role="img" aria-label={name} title={name}>
                {bar}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Says how many private articles a list leaves out, without naming any. */
function LeftOut({ count }: { count: number }) {
  if (!count) return null;
  return (
    <p className="wiki-dir-left-out">
      {counted(count, "private article")} hidden
    </p>
  );
}

/** Scrolls a row, where it is too narrow for its links, to the current one. */
export function showCurrent(row: HTMLElement | null) {
  const here = row?.querySelector<HTMLElement>("[aria-current]");
  if (row && here)
    row.scrollLeft =
      here.offsetLeft -
      row.offsetLeft -
      (row.clientWidth - here.offsetWidth) / 2;
}

/** Articles A to Z in one table, a group for each letter. */
function LetterIndex({
  articles,
  label,
  bar = false,
  ...table
}: {
  articles: readonly WikiSummary[];
  label: string;
  /** The jump bar, for long lists. */
  bar?: boolean;
} & Pick<Parameters<typeof ArticleTable>[0], "sort" | "onSortChange">) {
  const groups = useMemo(() => byLetter(articles), [articles]);
  const letterOf = useMemo(
    () =>
      new Map(
        groups.flatMap(({ letter, articles: found }) =>
          found.map(({ slug }) => [slug, letter] as const),
        ),
      ),
    [groups],
  );
  const root = useRef<HTMLDivElement>(null);
  const jump = (letter: string) => {
    const row =
      root.current?.querySelectorAll<HTMLElement>("[data-group-row]")[
        groups.findIndex((group) => group.letter === letter)
      ];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row?.scrollIntoView({
      block: "start",
      behavior: calm ? "auto" : "smooth",
    });
    row?.parentElement
      ?.querySelector<HTMLElement>("[data-row-link]")
      ?.focus({ preventScroll: true });
  };
  const has = new Set(groups.map(({ letter }) => letter));
  return (
    <div className="wiki-dir-index" ref={root} data-bar={bar || undefined}>
      {bar && (
        <nav className="wiki-dir-letters" aria-label="Jump to a letter">
          {LETTERS.filter((letter) => letter !== "#" || has.has("#")).map(
            (letter) => (
              <button
                key={letter}
                type="button"
                disabled={!has.has(letter)}
                onClick={() => jump(letter)}
              >
                {letter}
              </button>
            ),
          )}
        </nav>
      )}
      <ArticleTable
        {...table}
        label={label}
        articles={groups.flatMap(({ articles: found }) => found)}
        groupBy={({ slug }) => letterOf.get(slug)!}
        groupLabel={(letter) => (letter === "#" ? "Other" : letter)}
      />
    </div>
  );
}

/** Every article: the encyclopedia's index. */
export function WikiAll() {
  const { articles, index } = useWiki();
  const [picked, setPicked] = useState<ReadonlySet<WikiKind>>(new Set());
  const [sort, setSort] = useState<ArticleSort>({
    key: "title",
    direction: "asc",
  });
  const links = useMemo(() => linkCounts(articles), [articles]);
  const counts = useMemo(() => countWikiKinds(articles), [articles]);
  const shown = useMemo(() => {
    const list = articles.filter(
      ({ kind }) => !picked.size || picked.has(kind),
    );
    const order = {
      title: byTitle,
      links: (a: WikiSummary, b: WikiSummary) =>
        (links.get(a.slug) ?? 0) - (links.get(b.slug) ?? 0),
      words: (a: WikiSummary, b: WikiSummary) => a.words - b.words,
      updated: (a: WikiSummary, b: WikiSummary) =>
        Date.parse(a.updatedAt) - Date.parse(b.updatedAt),
    }[sort.key];
    const way = sort.direction === "asc" ? 1 : -1;
    return list.sort((a, b) => order(a, b) * way || byTitle(a, b));
  }, [articles, picked, sort, links]);
  const of = `of ${counted(articles.length, "article")}`;
  useWikiHead({
    title: "All articles",
    count: shown.length,
    noun: picked.size ? [of, of] : undefined,
    meta: counted(
      shown.reduce((sum, { words }) => sum + words, 0),
      "word",
    ),
  });
  const table = { sort, onSortChange: setSort, label: "All articles" };
  return (
    <div className="wiki-dir">
      <WikiKindChips
        label="Kind of article"
        counts={counts}
        picked={picked}
        onPicked={setPicked}
      />
      {shown.length === 0 ? (
        <StateNotice kind="empty" title="No articles yet" />
      ) : sort.key === "title" && sort.direction === "asc" ? (
        <LetterIndex {...table} articles={shown} bar />
      ) : (
        <ArticleTable {...table} articles={shown} />
      )}
      <LeftOut count={index.articles.length - articles.length} />
    </div>
  );
}

type CategoryRow = {
  id: string;
  name: string;
  articles: readonly WikiSummary[];
};

/** Every category, with a few of its best connected articles. */
export function WikiCategories() {
  const { articles } = useWiki();
  const [sort, setSort] = useState<{
    key: string;
    direction: "asc" | "desc";
  }>({ key: "name", direction: "asc" });
  const categories = useMemo<CategoryRow[]>(() => {
    const order = [...articles].sort(byLinks(linkCounts(articles)));
    return categoriesOf(order);
  }, [articles]);
  const shown = useMemo(() => {
    // They arrive A to Z, and equal sizes stay that way.
    const way = sort.direction === "asc" ? 1 : -1;
    if (sort.key === "articles")
      return [...categories].sort(
        (a, b) => (a.articles.length - b.articles.length) * way,
      );
    return way === 1 ? categories : [...categories].reverse();
  }, [categories, sort]);
  useWikiHead({
    title: "Categories",
    count: categories.length,
    noun: ["category", "categories"],
  });
  if (!categories.length)
    return <StateNotice kind="empty" title="No categories yet" />;
  return (
    <DataTable
      tableId="wiki-categories"
      label="Categories"
      noun={["category", "categories"]}
      rows={shown}
      rowKey="id"
      sort={sort}
      onSortChange={setSort}
      columns={[
        {
          key: "name",
          header: "Category",
          sortable: true,
          render: ({ name }) => (
            <RowTitle
              icon={TagSimpleIcon}
              kind="Category"
              title={name}
              href={wikiCategoryHref(name)}
            />
          ),
        },
        {
          key: "best",
          header: "Best connected",
          share: 0.6,
          compact: "detail",
          compactLabel: false,
          render: ({ articles: found }) => {
            const names = found
              .slice(0, 3)
              .map(({ title }) => title)
              .join(", ");
            return <LineCell title={names}>{names}</LineCell>;
          },
        },
        {
          key: "articles",
          header: "Articles",
          sortable: true,
          width: CELL_WIDTHS.time,
          numeric: true,
          compact: "trailing",
          compactLabel: false,
          render: ({ articles: found }) => <Figure value={found.length} />,
        },
      ]}
    />
  );
}

/** One category's articles, A to Z. */
export function WikiCategory({ id }: { id: string }) {
  const { articles, index } = useWiki();
  const categories = useMemo(() => categoriesOf(articles), [articles]);
  const category = categories.find((one) => one.id === id);
  const related = useMemo(
    () => relatedCategories(categories, id),
    [categories, id],
  );
  const hidden = useMemo(
    () =>
      index.articles.filter(({ categories: names }) =>
        names.some((name) => wikiSlug(name) === id),
      ).length - (category?.articles.length ?? 0),
    [index, id, category],
  );
  useWikiHead({
    title: category?.name ?? "Category",
    count: category?.articles.length,
    meta: category && "Category",
  });
  if (!category)
    return (
      <div className="wiki-dir">
        <StateNotice
          kind="empty"
          title={
            hidden
              ? "Everything in this category is hidden"
              : "No category at this address"
          }
          action={<a href={wikiSpecialHref("categories")}>All categories</a>}
        />
        <LeftOut count={hidden} />
      </div>
    );
  return (
    <div className="wiki-dir">
      <LetterIndex
        label={category.name}
        articles={category.articles}
        bar={category.articles.length > 60}
      />
      <LeftOut count={hidden} />
      {related.length > 0 && (
        <WorkspaceSection
          title="Often filed with"
          href={wikiSpecialHref("categories")}
        >
          <LinkChips
            items={related.map(({ category: other, shared }) => ({
              key: other.id,
              href: wikiCategoryHref(other.name),
              name: other.name,
              count: shared,
              title: `${counted(shared, "article")} in both`,
            }))}
          />
        </WorkspaceSection>
      )}
    </div>
  );
}

const YEAR_EVENTS = 24;

/** A kind's events, one year at a time. */
function YearByYear({ events }: { events: readonly WikiEvent[] }) {
  const years = useMemo(() => eventYears(events), [events]);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const year =
    picked && years.some(({ year: one, count }) => one === picked && count)
      ? picked
      : years.at(-1)?.year;
  const found = useMemo(
    () =>
      events
        .filter(({ at }) => at.startsWith(year ?? "-"))
        .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
    [events, year],
  );
  if (!year) return null;
  const shown = all ? found : found.slice(0, YEAR_EVENTS);
  return (
    <WorkspaceSection title="Year by year">
      <div className="wiki-panel">
        {years.length > 1 && (
          <YearBars
            years={years}
            selected={year}
            onSelect={(next) => {
              setPicked(next);
              setAll(false);
            }}
          />
        )}
        <h3 className="wiki-subheading" aria-live="polite">
          {year}
          <span>{counted(found.length, "event")}</span>
        </h3>
        <HistoryList
          label={`Events in ${year}`}
          items={shown.map((event, at) => ({
            key: at,
            at: (
              <time dateTime={event.at}>
                {event.at.length === 10
                  ? monthDay(event.at)
                  : event.at.length === 7
                    ? wikiDate(event.at).split(" ")[0]
                    : ""}
              </time>
            ),
            value: <LineOf text={event.text} slug={event.slug} />,
          }))}
        />
        {found.length > YEAR_EVENTS && (
          <Button
            label={
              all ? "Show fewer" : `Show ${found.length - YEAR_EVENTS} more`
            }
            size="sm"
            variant="ghost"
            aria-expanded={all}
            onClick={({ currentTarget }) => {
              const list = currentTarget.parentElement?.querySelector("ol");
              fold(list, () => setAll(!all), {
                leaving: all
                  ? ([...(list?.children ?? [])].slice(
                      YEAR_EVENTS,
                    ) as HTMLElement[])
                  : [],
              });
            }}
          />
        )}
      </div>
    </WorkspaceSection>
  );
}

const SPANS = 14;

/** When each project was active, from its first dated event to its last. */
function Spans({
  articles,
  events,
}: {
  articles: readonly WikiSummary[];
  events: readonly WikiEvent[];
}) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const spans = eventSpans(events);
    return articles
      .flatMap((article) => {
        const span = spans.get(article.slug);
        return span ? [{ article, ...span }] : [];
      })
      .sort((a, b) => (a.to < b.to ? 1 : a.to > b.to ? -1 : 0));
  }, [articles, events]);
  if (rows.length < 2) return null;
  const shown = (all ? rows : rows.slice(0, SPANS)).slice();
  shown.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const first = Math.floor(yearPoint(shown[0]!.from));
  const last =
    Math.max(...shown.map(({ to }) => Math.floor(yearPoint(to)))) + 1;
  const place = (at: string) => (yearPoint(at) - first) / (last - first);
  const step = Math.max(1, Math.ceil((last - first) / 6));
  const ticks: number[] = [];
  for (let year = first; year < last; year += step) ticks.push(year);
  return (
    <WorkspaceSection
      title={
        all || rows.length <= SPANS ? "First to latest" : "Latest activity"
      }
    >
      <div className="wiki-panel wiki-dir-spans">
        <div className="wiki-dir-ticks" aria-hidden="true">
          {ticks.map((year) => (
            <span
              key={year}
              style={
                { "--from": (year - first) / (last - first) } as CSSProperties
              }
            >
              {year}
            </span>
          ))}
        </div>
        <ul>
          {shown.map(({ article, from, to, count }) => {
            const when =
              from === to
                ? wikiDate(from)
                : `${wikiDate(from)} to ${wikiDate(to)}`;
            return (
              <li key={article.slug}>
                <span className="wiki-dir-span-name">
                  <WikiLink slug={article.slug}>{article.title}</WikiLink>
                </span>
                <span
                  className="wiki-dir-span"
                  role="img"
                  aria-label={`${when}, ${counted(count, "event")}`}
                  title={`${when}, ${counted(count, "event")}`}
                >
                  <span
                    style={
                      {
                        "--from": place(from),
                        "--to": place(to),
                      } as CSSProperties
                    }
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {rows.length > SPANS && (
        <Button
          label={all ? "Show fewer" : `Show all ${rows.length}`}
          size="sm"
          variant="ghost"
          aria-expanded={all}
          onClick={({ currentTarget }) =>
            fold(currentTarget.parentElement?.querySelector("ul"), () =>
              setAll(!all),
            )
          }
        />
      )}
    </WorkspaceSection>
  );
}

const LEADING = 10;

/** The articles of a kind that others link to most. */
function Leading({
  title,
  articles,
  links,
}: {
  title: string;
  articles: readonly WikiSummary[];
  links: ReadonlyMap<string, number>;
}) {
  const top = articles
    .filter(({ slug }) => links.get(slug))
    .sort(byLinks(links))
    .slice(0, LEADING);
  // A list this short is already all below.
  if (articles.length <= LEADING || top.length < 3) return null;
  return (
    <WorkspaceSection title={title}>
      <ArticleTable label={title} articles={top} brief />
    </WorkspaceSection>
  );
}

type EraRow = { slug: string; article: WikiSummary; events: number };

/** Years and eras in the order they happened. */
function Eras({
  articles,
  events,
}: {
  articles: readonly WikiSummary[];
  events: readonly WikiEvent[];
}) {
  const rows = useMemo<EraRow[]>(
    () =>
      erasInOrder(articles, events).map(({ article, events: count }) => ({
        slug: article.slug,
        article,
        events: count,
      })),
    [articles, events],
  );
  return (
    <div className="wiki-dir-index">
      <DataTable
        tableId="wiki-eras"
        label="Years and eras"
        noun={["era", "eras"]}
        rows={rows}
        rowKey="slug"
        columns={[
          {
            key: "era",
            header: "Era",
            render: ({ article }) => <ArticleTitle article={article} />,
          },
          {
            key: "about",
            header: "About",
            share: 0.7,
            compact: "detail",
            compactLabel: false,
            render: ({ article: { description } }) => (
              <LineCell title={description}>{description}</LineCell>
            ),
          },
          {
            key: "events",
            header: "Events",
            width: CELL_WIDTHS.figure,
            numeric: true,
            compact: "trailing",
            compactLabel: false,
            render: ({ events: count }) => <Figure value={count} />,
          },
        ]}
      />
    </div>
  );
}

/** The front page of one kind of article. */
export function WikiPortal({ kind }: { kind: WikiKind }) {
  const { articles, events, index } = useWiki();
  const links = useMemo(() => linkCounts(articles), [articles]);
  const own = useMemo(
    () => articles.filter((article) => article.kind === kind),
    [articles, kind],
  );
  const dated = useMemo(() => {
    const slugs = new Set(own.map(({ slug }) => slug));
    return events.filter(({ slug }) => slugs.has(slug));
  }, [own, events]);
  const hidden =
    index.articles.filter((article) => article.kind === kind).length -
    own.length;
  const portals = useRef<HTMLElement>(null);
  useEffect(() => {
    showCurrent(portals.current);
  }, [kind]);
  const { label, one } = WIKI_KINDS[kind];
  const Glyph = WIKI_KIND_ICONS[kind];
  const years = eventYears(dated);
  const words = own.reduce((sum, article) => sum + article.words, 0);
  useWikiHead({
    title: label,
    count: own.length,
    meta: !own.length
      ? undefined
      : years.length
        ? `${counted(words, "word")}, ${counted(dated.length, "dated event")} since ${years[0]!.year}`
        : counted(words, "word"),
  });
  return (
    <div className="wiki-dir">
      <nav ref={portals} className="wiki-nav" aria-label="Portals">
        {WIKI_KIND_LIST.filter(
          (other) =>
            other === kind || articles.some((item) => item.kind === other),
        ).map((other) => (
          <a
            key={other}
            href={wikiPortalHref(other)}
            aria-current={other === kind ? "page" : undefined}
          >
            {WIKI_KINDS[other].label}
          </a>
        ))}
      </nav>
      {own.length === 0 ? (
        <StateNotice
          kind="empty"
          icon={Glyph}
          title={
            hidden
              ? "Every article here is hidden"
              : `No ${one.toLowerCase()} articles yet`
          }
        />
      ) : kind === "era" ? (
        <Eras articles={own} events={events} />
      ) : (
        <>
          <Leading
            title={kind === "person" ? "Who comes up most" : "Most connected"}
            articles={own}
            links={links}
          />
          {kind === "project" && <Spans articles={own} events={dated} />}
          <YearByYear events={dated} />
          <WorkspaceSection title="A to Z">
            <LetterIndex label={label} articles={own} />
          </WorkspaceSection>
        </>
      )}
      <LeftOut count={hidden} />
    </div>
  );
}

/** The latest changes, a day at a time. */
export function WikiRecent() {
  const { index, bySlug, shows } = useWiki();
  const days = useMemo(
    () =>
      byDay(index.recent.filter(({ slug }) => shows(bySlug.get(slug)!.tier))),
    [index, bySlug, shows],
  );
  const today = easternDay(new Date());
  const changes = days.flatMap((day) => day.changes);
  useWikiHead({
    title: "Recent changes",
    count: changes.length,
    noun: ["change", "changes"],
    meta: changes.length ? `Over ${counted(days.length, "day")}` : undefined,
  });
  return (
    <div className="wiki-dir">
      {changes.length === 0 ? (
        <StateNotice kind="empty" title="No changes yet" />
      ) : (
        <ChangeTable
          label="Recent changes"
          changes={changes}
          dayLabel={(day) =>
            day === today
              ? "Today"
              : `${weekdayOf(day)}, ${monthDay(day)}, ${day.slice(0, 4)}`
          }
        />
      )}
      <LeftOut
        count={
          new Set(
            index.recent
              .filter(({ slug }) => !shows(bySlug.get(slug)!.tier))
              .map(({ slug }) => slug),
          ).size
        }
      />
    </div>
  );
}
