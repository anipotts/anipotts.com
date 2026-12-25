import React, {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Button } from "@astryxdesign/core/Button";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  ArrowsDownUpIcon,
  EyeIcon,
  FunnelSimpleIcon,
} from "@phosphor-icons/react";
import {
  WIKI_KIND_LIST,
  WIKI_KINDS,
  type WikiEvent,
  type WikiIndex,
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
  wikiHref,
  wikiPortalHref,
  wikiSpecialHref,
} from "../../lib/wiki-routes";
import { wikiDate, wikiSlug } from "../../lib/wiki-text";
import { FilterMenu, StateNotice } from "../workspace/Workspace";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { WikiLine, WikiLink } from "./WikiText";
import "./directory.css";

/** Where a size falls between the smallest and the largest, 0 to 1. */
export function shareOf(size: number, sizes: readonly number[]): number {
  const [low, high] = [Math.min(...sizes), Math.max(...sizes)].map(Math.sqrt);
  return high! > low! ? (Math.sqrt(size) - low!) / (high! - low!) : 0.5;
}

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

/** Words added and removed, as "+14 −3". */
function Delta({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="wiki-dir-delta">
      <span data-sign="added">
        <span className="sr-only">Added </span>+{added.toLocaleString("en-US")}
      </span>{" "}
      <span data-sign="removed">
        {removed > 0 && (
          <>
            <span className="sr-only">Removed </span>
            {"\u2212"}
            {removed.toLocaleString("en-US")}
          </>
        )}
      </span>
    </span>
  );
}

export function Change({ change }: { change: WikiIndex["recent"][number] }) {
  const { bySlug } = useWiki();
  return (
    <li className="wiki-dir-change">
      <span className="wiki-dir-change-text">
        <WikiLink slug={change.slug}>{bySlug.get(change.slug)!.title}</WikiLink>
        <span>{change.summary}</span>
      </span>
      <Delta added={change.added} removed={change.removed} />
    </li>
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

function PageHead({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="wiki-dir-head">
      <h1 className="wiki-title">{title}</h1>
      {children}
    </header>
  );
}

/** Says how many private articles a list leaves out, without naming any. */
function Covered({ count }: { count: number }) {
  const { setRevealed } = useWiki();
  if (!count) return null;
  return (
    <p className="wiki-dir-covered">
      {counted(count, "private article")} {count === 1 ? "is" : "are"} covered.{" "}
      <Button
        label={count === 1 ? "Show it" : "Show them"}
        size="sm"
        variant="ghost"
        icon={<EyeIcon weight="regular" aria-hidden="true" />}
        onClick={() => setRevealed(true)}
      />
    </p>
  );
}

function Filter({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="wiki-dir-filter">
      <TextInput
        label={label}
        isLabelHidden
        placeholder={label}
        value={value}
        onChange={(next) => onChange(next)}
        startIcon={FunnelSimpleIcon}
        hasClear
        width="100%"
      />
    </div>
  );
}

const folded = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word typed has to appear in the title, another name or the
 * description. */
function matcher(q: string) {
  const words = folded(q).split(/\s+/).filter(Boolean);
  return (article: WikiSummary) => {
    if (!words.length) return true;
    const text = folded(
      [article.title, ...article.aliases, article.description].join(" "),
    );
    return words.every((word) => text.includes(word));
  };
}

function Entry({
  article,
  figure,
  kind = false,
}: {
  article: WikiSummary;
  figure?: ReactNode;
  kind?: boolean;
}) {
  const Glyph = WIKI_KIND_ICONS[article.kind];
  return (
    <li className="wiki-dir-entry">
      <span className="wiki-dir-entry-name">
        <WikiLink slug={article.slug} preview={false}>
          {article.title}
        </WikiLink>
        {kind && (
          <span title={WIKI_KINDS[article.kind].one}>
            <Glyph weight="regular" aria-hidden="true" />
            <span className="sr-only">{WIKI_KINDS[article.kind].one}</span>
          </span>
        )}
        {figure && <span className="wiki-dir-entry-figure">{figure}</span>}
      </span>
      <span className="wiki-dir-entry-text">{article.description}</span>
    </li>
  );
}

/** Scrolls a row, where it is too narrow for its links, to the current one. */
function showCurrent(row: HTMLElement | null) {
  const here = row?.querySelector<HTMLElement>("[aria-current]");
  if (row && here)
    row.scrollLeft =
      here.offsetLeft -
      row.offsetLeft -
      (row.clientWidth - here.offsetWidth) / 2;
}

/** Articles under their letters, set in columns like a printed index. */
function LetterIndex({
  articles,
  kinds,
  bar = false,
}: {
  articles: readonly WikiSummary[];
  /** Mark each entry's kind. */
  kinds?: boolean;
  /** The jump bar, for long lists. */
  bar?: boolean;
}) {
  const groups = useMemo(() => byLetter(articles), [articles]);
  const root = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (!bar || typeof IntersectionObserver === "undefined") return;
    const near = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const letter = (target as HTMLElement).dataset.letter!;
          if (isIntersecting) near.add(letter);
          else near.delete(letter);
        }
        setCurrent(LETTERS.find((letter) => near.has(letter)) ?? null);
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    root.current
      ?.querySelectorAll("[data-letter]")
      .forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [bar, groups]);
  const letters = useRef<HTMLElement>(null);
  useEffect(() => showCurrent(letters.current), [current]);
  const jump = (letter: string) => {
    const section = root.current?.querySelector<HTMLElement>(
      `[data-letter="${letter}"]`,
    );
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section?.scrollIntoView({
      block: "start",
      behavior: calm ? "auto" : "smooth",
    });
    section?.querySelector("h2")?.focus({ preventScroll: true });
  };
  const has = new Set(groups.map(({ letter }) => letter));
  return (
    <div className="wiki-dir-index" ref={root} data-bar={bar || undefined}>
      {bar && (
        <nav
          ref={letters}
          className="wiki-dir-letters"
          aria-label="Jump to a letter"
        >
          {LETTERS.filter((letter) => letter !== "#" || has.has("#")).map(
            (letter) => (
              <button
                key={letter}
                type="button"
                disabled={!has.has(letter)}
                aria-current={current === letter ? "true" : undefined}
                onClick={() => jump(letter)}
              >
                {letter}
              </button>
            ),
          )}
        </nav>
      )}
      {groups.map(({ letter, articles: found }) => (
        <section
          key={letter}
          className="wiki-dir-letter"
          data-letter={letter}
          aria-label={letter === "#" ? "Other" : letter}
        >
          <h2 tabIndex={-1}>{letter}</h2>
          <ul className="wiki-dir-entries">
            {found.map((article) => (
              <Entry key={article.slug} article={article} kind={kinds} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const SORTS = {
  title: "A to Z",
  words: "Longest",
  links: "Most linked",
  updated: "Recently changed",
} as const;
type Sort = keyof typeof SORTS;

function KindPills({
  counts,
  total,
  value,
  onChange,
}: {
  counts: ReadonlyMap<WikiKind, number>;
  total: number;
  value: WikiKind | null;
  onChange: (kind: WikiKind | null) => void;
}) {
  return (
    <div className="wiki-dir-kinds" role="group" aria-label="Kind of article">
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
      >
        Everything <small>{total}</small>
      </button>
      {WIKI_KIND_LIST.filter((kind) => counts.get(kind)).map((kind) => {
        const Glyph = WIKI_KIND_ICONS[kind];
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={value === kind}
            onClick={() => onChange(value === kind ? null : kind)}
          >
            <Glyph weight="regular" aria-hidden="true" />
            {WIKI_KINDS[kind].label} <small>{counts.get(kind)}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Every article: the encyclopedia's index. */
export function WikiAll() {
  const { articles, index } = useWiki();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<WikiKind | null>(null);
  const [sort, setSort] = useState<Sort>("title");
  const query = useDeferredValue(q);
  const links = useMemo(() => linkCounts(articles), [articles]);
  const found = useMemo(
    () => articles.filter(matcher(query)),
    [articles, query],
  );
  const counts = useMemo(() => {
    const kinds = new Map<WikiKind, number>();
    for (const article of found)
      kinds.set(article.kind, (kinds.get(article.kind) ?? 0) + 1);
    return kinds;
  }, [found]);
  const shown = useMemo(() => {
    const list = kind
      ? found.filter((article) => article.kind === kind)
      : [...found];
    if (sort === "words")
      return list.sort((a, b) => b.words - a.words || byTitle(a, b));
    if (sort === "links") return list.sort(byLinks(links));
    if (sort === "updated")
      return list.sort(
        (a, b) =>
          Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || byTitle(a, b),
      );
    return list;
  }, [found, kind, sort, links]);
  const figure = (article: WikiSummary) =>
    sort === "words"
      ? counted(article.words, "word")
      : sort === "links"
        ? counted(links.get(article.slug) ?? 0, "link")
        : wikiDate(easternDay(article.updatedAt));
  return (
    <div className="wiki-dir">
      <PageHead title="All articles">
        <p className="wiki-dir-intro">
          {shown.length === articles.length
            ? counted(articles.length, "article")
            : `${shown.length.toLocaleString("en-US")} of ${counted(articles.length, "article")}`}
          ,{" "}
          {counted(
            shown.reduce((sum, { words }) => sum + words, 0),
            "word",
          )}
          <span className="sr-only" role="status">
            {counted(shown.length, "article")} listed
          </span>
        </p>
      </PageHead>
      <div className="wiki-dir-tools">
        <Filter label="Filter articles" value={q} onChange={setQ} />
        <FilterMenu
          label="Sort"
          value={SORTS[sort]}
          icon={ArrowsDownUpIcon}
          isActive={sort !== "title"}
          showLabel
        >
          <DropdownMenuRadioGroup
            label="Sort"
            value={sort}
            onChange={(value) => setSort(value as Sort)}
          >
            {Object.entries(SORTS).map(([value, label]) => (
              <DropdownMenuRadioItem key={value} value={value} label={label} />
            ))}
          </DropdownMenuRadioGroup>
        </FilterMenu>
        <KindPills
          counts={counts}
          total={found.length}
          value={kind}
          onChange={setKind}
        />
      </div>
      {shown.length === 0 ? (
        <StateNotice
          kind="empty"
          title="No articles match"
          action={
            <Button
              label="Clear filters"
              size="sm"
              variant="secondary"
              onClick={() => {
                setQ("");
                setKind(null);
              }}
            />
          }
        />
      ) : sort === "title" ? (
        <LetterIndex articles={shown} kinds={!kind} bar />
      ) : (
        <ol className="wiki-dir-entries wiki-dir-ranked">
          {shown.map((article) => (
            <Entry
              key={article.slug}
              article={article}
              kind={!kind}
              figure={figure(article)}
            />
          ))}
        </ol>
      )}
      <Covered count={index.articles.length - articles.length} />
    </div>
  );
}

/** Every category, with a few of its best connected articles. */
export function WikiCategories() {
  const { articles } = useWiki();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"title" | "size">("title");
  const categories = useMemo(() => {
    const order = [...articles].sort(byLinks(linkCounts(articles)));
    return categoriesOf(order);
  }, [articles]);
  const shown = useMemo(() => {
    const words = folded(q).split(/\s+/).filter(Boolean);
    const found = categories.filter(({ name }) =>
      words.every((word) => folded(name).includes(word)),
    );
    return sort === "size"
      ? found.sort((a, b) => b.articles.length - a.articles.length)
      : found;
  }, [categories, q, sort]);
  return (
    <div className="wiki-dir">
      <PageHead title="Categories">
        <p className="wiki-dir-intro">
          {shown.length === categories.length
            ? counted(categories.length, "category", "categories")
            : `${shown.length} of ${counted(categories.length, "category", "categories")}`}
        </p>
      </PageHead>
      <div className="wiki-dir-tools">
        <Filter label="Filter categories" value={q} onChange={setQ} />
        <FilterMenu
          label="Sort"
          value={sort === "size" ? "Largest" : "A to Z"}
          icon={ArrowsDownUpIcon}
          isActive={sort === "size"}
          showLabel
        >
          <DropdownMenuRadioGroup
            label="Sort"
            value={sort}
            onChange={(value) => setSort(value as typeof sort)}
          >
            <DropdownMenuRadioItem value="title" label="A to Z" />
            <DropdownMenuRadioItem value="size" label="Largest" />
          </DropdownMenuRadioGroup>
        </FilterMenu>
      </div>
      {shown.length === 0 ? (
        <StateNotice
          kind="empty"
          title={q ? "No categories match" : "No categories yet"}
        />
      ) : (
        <ul className="wiki-dir-categories">
          {shown.map(({ id, name, articles: found }) => (
            <li key={id}>
              <a href={wikiCategoryHref(name)}>
                <span>{name}</span>
                <small aria-label={counted(found.length, "article")}>
                  {found.length}
                </small>
              </a>
              <p>
                {found
                  .slice(0, 3)
                  .map(({ title }) => title)
                  .join(", ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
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
  const covered = useMemo(
    () =>
      index.articles.filter(({ categories: names }) =>
        names.some((name) => wikiSlug(name) === id),
      ).length - (category?.articles.length ?? 0),
    [index, id, category],
  );
  if (!category)
    return (
      <div className="wiki-dir">
        <PageHead title="Category" />
        <StateNotice
          kind="empty"
          title={
            covered
              ? "Everything in this category is covered"
              : "No category at this address"
          }
          action={<a href={wikiSpecialHref("categories")}>All categories</a>}
        />
        <Covered count={covered} />
      </div>
    );
  return (
    <div className="wiki-dir">
      <PageHead title={category.name}>
        <p className="wiki-dir-intro">
          <a className="wiki-link" href={wikiSpecialHref("categories")}>
            Category
          </a>{" "}
          with {counted(category.articles.length, "article")}
        </p>
      </PageHead>
      {related.length > 0 && (
        <section
          className="wiki-dir-related"
          aria-labelledby="wiki-dir-related"
        >
          <h2 id="wiki-dir-related">Often filed with</h2>
          <ul>
            {related.map(({ category: other, shared }) => (
              <li key={other.id}>
                <a
                  href={wikiCategoryHref(other.name)}
                  title={`${counted(shared, "article")} in both`}
                >
                  {other.name} <small>{shared}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <LetterIndex
        articles={category.articles}
        kinds
        bar={category.articles.length > 60}
      />
      <Covered count={covered} />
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
    <section className="wiki-dir-section" aria-labelledby="wiki-dir-years">
      <h2 className="wiki-heading" id="wiki-dir-years">
        Year by year
      </h2>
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
      <div className="wiki-dir-year">
        <h3 aria-live="polite">{year}</h3>
        <ol>
          {shown.map((event, at) => (
            <li key={at}>
              <time dateTime={event.at}>
                {event.at.length === 10
                  ? monthDay(event.at)
                  : event.at.length === 7
                    ? wikiDate(event.at).split(" ")[0]
                    : ""}
              </time>
              <LineOf text={event.text} slug={event.slug} />
            </li>
          ))}
        </ol>
        {found.length > YEAR_EVENTS && (
          <Button
            label={
              all ? "Show fewer" : `Show ${found.length - YEAR_EVENTS} more`
            }
            size="sm"
            variant="ghost"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          />
        )}
      </div>
    </section>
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
    <section className="wiki-dir-section" aria-labelledby="wiki-dir-spans">
      <h2 className="wiki-heading" id="wiki-dir-spans">
        {all || rows.length <= SPANS ? "First to latest" : "Latest activity"}
      </h2>
      <div className="wiki-dir-spans">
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
          onClick={() => setAll(!all)}
        />
      )}
    </section>
  );
}

/** Names set larger the more articles link to them. */
function Names({
  articles,
  links,
}: {
  articles: readonly WikiSummary[];
  links: ReadonlyMap<string, number>;
}) {
  const top = useMemo(
    () => [...articles].sort(byLinks(links)).slice(0, 24).sort(byTitle),
    [articles, links],
  );
  const sizes = top.map(({ slug }) => links.get(slug) ?? 0);
  if (top.length < 3) return null;
  return (
    <section className="wiki-dir-section" aria-labelledby="wiki-dir-names">
      <h2 className="wiki-heading" id="wiki-dir-names">
        Who comes up most
      </h2>
      <ul className="wiki-dir-names">
        {top.map((article, at) => (
          <li
            key={article.slug}
            style={{ "--share": shareOf(sizes[at]!, sizes) } as CSSProperties}
          >
            <WikiLink slug={article.slug}>{article.title}</WikiLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Leading({
  articles,
  links,
}: {
  articles: readonly WikiSummary[];
  links: ReadonlyMap<string, number>;
}) {
  const top = articles
    .filter(({ slug }) => links.get(slug))
    .sort(byLinks(links))
    .slice(0, 6);
  if (top.length < 3) return null;
  return (
    <section className="wiki-dir-section" aria-labelledby="wiki-dir-leading">
      <h2 className="wiki-heading" id="wiki-dir-leading">
        Most connected
      </h2>
      <ol className="wiki-dir-leading">
        {top.map((article) => (
          <li key={article.slug}>
            <WikiLink slug={article.slug}>{article.title}</WikiLink>
            <p>{article.description}</p>
            <small>{counted(links.get(article.slug)!, "link")} here</small>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Years and eras in the order they happened. */
function Eras({
  articles,
  events,
}: {
  articles: readonly WikiSummary[];
  events: readonly WikiEvent[];
}) {
  const eras = useMemo(() => erasInOrder(articles, events), [articles, events]);
  const most = Math.max(...eras.map(({ events: count }) => count), 1);
  return (
    <ol className="wiki-dir-eras">
      {eras.map(({ article, year, events: count }) => (
        <li key={article.slug} data-year={year ? "" : undefined}>
          <a href={wikiHref(article.slug)}>
            <strong>{article.title}</strong>
            <span>{article.description}</span>
            {count > 0 && (
              <small>
                {year && (
                  <span
                    className="wiki-dir-era-bar"
                    aria-hidden="true"
                    style={{ "--share": count / most } as CSSProperties}
                  />
                )}
                {counted(count, "event")}
              </small>
            )}
          </a>
        </li>
      ))}
    </ol>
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
  const covered =
    index.articles.filter((article) => article.kind === kind).length -
    own.length;
  const portals = useRef<HTMLElement>(null);
  useEffect(() => {
    showCurrent(portals.current);
  }, [kind]);
  const { label, one } = WIKI_KINDS[kind];
  const Glyph = WIKI_KIND_ICONS[kind];
  const years = eventYears(dated);
  return (
    <div className="wiki-dir">
      <PageHead
        title={
          <span className="wiki-dir-portal-title">
            <Glyph weight="regular" aria-hidden="true" />
            {label}
          </span>
        }
      >
        {own.length > 0 && (
          <p className="wiki-dir-intro">
            {counted(own.length, "article")},{" "}
            {counted(
              own.reduce((sum, { words }) => sum + words, 0),
              "word",
            )}
            {years.length > 0 &&
              `, ${counted(dated.length, "dated event")} since ${years[0]!.year}`}
          </p>
        )}
        <nav ref={portals} className="wiki-dir-portals" aria-label="Portals">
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
      </PageHead>
      {own.length === 0 ? (
        <StateNotice
          kind="empty"
          icon={Glyph}
          title={
            covered
              ? "Every article here is covered"
              : `No ${one.toLowerCase()} articles yet`
          }
        />
      ) : kind === "era" ? (
        <Eras articles={own} events={events} />
      ) : (
        <>
          {kind === "person" ? (
            <Names articles={own} links={links} />
          ) : (
            <Leading articles={own} links={links} />
          )}
          {kind === "project" && <Spans articles={own} events={dated} />}
          <YearByYear events={dated} />
          <section className="wiki-dir-section" aria-labelledby="wiki-dir-list">
            <h2 className="wiki-heading" id="wiki-dir-list">
              A to Z
            </h2>
            <LetterIndex articles={own} />
          </section>
        </>
      )}
      <Covered count={covered} />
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
  const changes = days.reduce((sum, day) => sum + day.changes.length, 0);
  return (
    <div className="wiki-dir">
      <PageHead title="Recent changes">
        {changes > 0 && (
          <p className="wiki-dir-intro">
            {counted(changes, "change")} over {counted(days.length, "day")}
          </p>
        )}
      </PageHead>
      {days.length === 0 ? (
        <StateNotice kind="empty" title="No changes yet" />
      ) : (
        <div className="wiki-dir-days">
          {days.map(({ day, changes: made }) => (
            <section key={day} aria-labelledby={`wiki-dir-day-${day}`}>
              <h2 id={`wiki-dir-day-${day}`}>
                <time dateTime={day}>
                  {monthDay(day)}
                  <small>
                    {day === today
                      ? "Today"
                      : `${weekdayOf(day)}, ${day.slice(0, 4)}`}
                  </small>
                </time>
              </h2>
              <ul>
                {made.map((change, at) => (
                  <Change key={at} change={change} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Covered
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
