import type {
  WikiEvent,
  WikiFact,
  WikiKind,
  WikiSummary,
} from "./private-reader-wiki";
import {
  parseWikiBody,
  wikiDate,
  wikiPlain,
  wikiSlug,
  type WikiInline,
} from "./wiki-text";

/**
 * What the encyclopedia's front page and directories work out from the index:
 * the day's picks, who links to whom, and the orders things are listed in.
 * Every function takes the articles, events or facts that may show, so a
 * covered article never counts toward anything here.
 */

const ZONE = "America/New_York";
const DAY_MS = 86_400_000;
const isoDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const weekday = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
});

/** The day in New York at this moment, as "2026-12-25". */
export const easternDay = (at: Date | string) => isoDay.format(new Date(at));

const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayNumber = (day: string) => Math.floor(dayStart(day) / DAY_MS);

export const weekdayOf = (day: string) => weekday.format(dayStart(day));
/** "2026-12-25" as "Friday, December 25, 2026". */
export const longDay = (day: string) => `${weekdayOf(day)}, ${wikiDate(day)}`;
/** "2026-12-25" as "December 25". */
export const monthDay = (day: string) => wikiDate(day).replace(/, \d+$/, "");

/** A stable order that looks shuffled, so neighbors in a list rotate apart. */
function scramble(text: string): number {
  let hash = 2166136261;
  for (let at = 0; at < text.length; at += 1)
    hash = Math.imul(hash ^ text.charCodeAt(at), 16777619);
  return hash >>> 0;
}
const scrambled = <T>(items: readonly T[], key: (item: T) => string): T[] =>
  items
    .map((item) => [scramble(key(item)), key(item), item] as const)
    .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
    .map(([, , item]) => item);

/**
 * The day's article: featured ones in turn, or the longest when none is
 * featured. Private articles stay out, so showing private text never swaps
 * the article on the page.
 */
export function featuredFor(
  articles: readonly WikiSummary[],
  day: string,
): WikiSummary | null {
  const open = articles.filter(({ tier }) => tier !== "intimate");
  const chosen = open.filter(({ featured }) => featured);
  const pool = chosen.length
    ? chosen
    : [...open].sort((a, b) => b.words - a.words).slice(0, 30);
  if (!pool.length) return null;
  return scrambled(pool, ({ slug }) => slug)[dayNumber(day) % pool.length]!;
}

/** The day's facts, from different articles where there are enough. */
export function factsFor(
  facts: readonly WikiFact[],
  day: string,
  size: number,
): WikiFact[] {
  const order = scrambled(facts, ({ slug, text }) => `${text} ${slug}`);
  const start = order.length ? (dayNumber(day) * size) % order.length : 0;
  const turn = [...order.slice(start), ...order.slice(0, start)];
  const seen = new Set<string>();
  const first = turn.filter(
    ({ slug }) => !seen.has(slug) && Boolean(seen.add(slug)),
  );
  return [...first, ...turn.filter((fact) => !first.includes(fact))].slice(
    0,
    size,
  );
}

/** Days from one month and day to another, around the year's end. */
function daysApart(from: string, to: string): number {
  // A leap year, so February 29 has a place.
  const at = (day: string) => Date.parse(`2024-${day.slice(5)}T00:00:00Z`);
  const apart = Math.round((at(to) - at(from)) / DAY_MS);
  if (apart > 183) return apart - 366;
  return apart < -183 ? apart + 366 : apart;
}

/** Events on this month and day, newest first. When there are only a few,
 * `near` adds the closest ones within a week, in calendar order. */
export function onThisDay(
  events: readonly WikiEvent[],
  day: string,
  enough = 4,
): { today: WikiEvent[]; near: WikiEvent[] } {
  const dated = events
    .filter(({ at }) => at.length === 10)
    .map((event) => ({ event, apart: daysApart(day, event.at) }));
  const newest = (a: WikiEvent, b: WikiEvent) => (a.at < b.at ? 1 : -1);
  const today = dated
    .filter(({ apart }) => apart === 0)
    .map(({ event }) => event)
    .sort(newest);
  const near = dated
    .filter(({ apart }) => apart !== 0 && Math.abs(apart) <= 7)
    .sort(
      (a, b) =>
        Math.abs(a.apart) - Math.abs(b.apart) || newest(a.event, b.event),
    )
    .slice(0, Math.max(0, enough - today.length))
    .sort((a, b) => a.apart - b.apart || newest(a.event, b.event))
    .map(({ event }) => event);
  return { today, near };
}

/** A line about an article, with the article's own name linked. `named` is
 * false when the line does not say which article it is about. */
export function linkedLine(
  text: string,
  slug: string,
  title: string,
): { text: string; named: boolean } {
  if (text.includes(`[[${slug}|`) || text.includes(`[[${slug}]]`))
    return { text, named: true };
  const at = text.includes("[[") ? -1 : text.indexOf(title);
  if (at < 0 || /[[\]|\n]/.test(title)) return { text, named: false };
  return {
    text: `${text.slice(0, at)}[[${slug}|${title}]]${text.slice(at + title.length)}`,
    named: true,
  };
}

/** The first paragraphs of an article's lead, up to about `most` characters. */
export function leadOf(body: string, most = 900): WikiInline[][] {
  const lead: WikiInline[][] = [];
  let size = 0;
  for (const block of parseWikiBody(body).lead) {
    if (block.type !== "paragraph") continue;
    const length = wikiPlain(block.content).length;
    if (lead.length && size + length > most) break;
    lead.push(block.content);
    size += length;
  }
  return lead;
}

/** How many other articles link to each one. */
export function linkCounts(
  articles: readonly WikiSummary[],
): Map<string, number> {
  const counts = new Map(articles.map(({ slug }) => [slug, 0]));
  for (const { slug, links } of articles)
    for (const to of new Set(links))
      if (to !== slug && counts.has(to)) counts.set(to, counts.get(to)! + 1);
  return counts;
}

const collator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});
/** Indexes file "The garden" under G. */
const filed = (title: string) =>
  title.replace(/^(?:the|an?)\s+(?=\S)/i, "") || title;
export const byTitle = (a: WikiSummary, b: WikiSummary) =>
  collator.compare(filed(a.title), filed(b.title)) ||
  collator.compare(a.title, b.title);
export const byLinks =
  (counts: ReadonlyMap<string, number>) => (a: WikiSummary, b: WikiSummary) =>
    (counts.get(b.slug) ?? 0) - (counts.get(a.slug) ?? 0) || byTitle(a, b);

export const DIGITS = "0-9";
export const LETTERS = [DIGITS, ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];
/** The letter an article is filed under. */
export function letterOf(title: string): string {
  const first = filed(title)
    .normalize("NFKD")
    .match(/[\p{L}\p{N}]/u)?.[0]
    ?.toUpperCase();
  if (first && /[A-Z]/.test(first)) return first;
  return first && /\d/.test(first) ? DIGITS : "#";
}
export type LetterGroup = { letter: string; articles: WikiSummary[] };
export function byLetter(articles: readonly WikiSummary[]): LetterGroup[] {
  const groups = new Map<string, WikiSummary[]>();
  for (const article of [...articles].sort(byTitle)) {
    const letter = letterOf(article.title);
    const group = groups.get(letter);
    if (group) group.push(article);
    else groups.set(letter, [article]);
  }
  return LETTERS.flatMap((letter) =>
    groups.has(letter) ? [{ letter, articles: groups.get(letter)! }] : [],
  );
}

export type CategorySummary = {
  id: string;
  name: string;
  articles: WikiSummary[];
};
/** Every category, A to Z. Two spellings with one address are one category. */
export function categoriesOf(
  articles: readonly WikiSummary[],
): CategorySummary[] {
  const found = new Map<string, CategorySummary>();
  for (const article of articles)
    for (const name of article.categories) {
      const id = wikiSlug(name);
      if (!id) continue;
      const category = found.get(id) ?? { id, name, articles: [] };
      if (!category.articles.includes(article)) category.articles.push(article);
      found.set(id, category);
    }
  return [...found.values()].sort((a, b) => collator.compare(a.name, b.name));
}

/** Categories that share articles with this one, the closest first. */
export function relatedCategories(
  categories: readonly CategorySummary[],
  id: string,
  most = 8,
): { category: CategorySummary; shared: number }[] {
  const own = new Set(categories.find((one) => one.id === id)?.articles);
  return categories
    .filter((category) => category.id !== id)
    .map((category) => ({
      category,
      shared: category.articles.filter((article) => own.has(article)).length,
    }))
    .filter(({ shared }) => shared > 0)
    .sort(
      (a, b) =>
        b.shared - a.shared ||
        collator.compare(a.category.name, b.category.name),
    )
    .slice(0, most);
}

/** Events in each year. Quiet years keep their place unless the span is too
 * long to draw. */
export function eventYears(
  events: readonly WikiEvent[],
): { year: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { at } of events)
    counts.set(at.slice(0, 4), (counts.get(at.slice(0, 4)) ?? 0) + 1);
  const years = [...counts.keys()].sort();
  if (!years.length) return [];
  const [first, last] = [Number(years[0]), Number(years.at(-1))];
  const drawn =
    last - first < 40
      ? Array.from({ length: last - first + 1 }, (_, at) =>
          String(first + at).padStart(4, "0"),
        )
      : years;
  return drawn.map((year) => ({ year, count: counts.get(year) ?? 0 }));
}

/** The first and last date an article's events name. */
export function eventSpans(
  events: readonly WikiEvent[],
): Map<string, { from: string; to: string; count: number }> {
  const spans = new Map<string, { from: string; to: string; count: number }>();
  for (const { slug, at } of events) {
    const span = spans.get(slug);
    if (!span) spans.set(slug, { from: at, to: at, count: 1 });
    else {
      if (at < span.from) span.from = at;
      if (at > span.to) span.to = at;
      span.count += 1;
    }
  }
  return spans;
}

/** "2025-07-02" as a point on a line of years, 2025.5. */
export function yearPoint(at: string): number {
  const [year, month = "1", day = "1"] = at.split("-");
  return Number(year) + (Number(month) - 1) / 12 + (Number(day) - 1) / 372;
}

/** Years and eras in the order they happened. An era with no date is last. */
export function erasInOrder(
  articles: readonly WikiSummary[],
  events: readonly WikiEvent[],
): { article: WikiSummary; year: string | null; events: number }[] {
  const spans = eventSpans(events);
  const years = new Map(
    eventYears(events).map(({ year, count }) => [year, count]),
  );
  return articles
    .filter(({ kind }) => kind === "era")
    .map((article) => {
      const year = /^\d{4}$/.test(article.title) ? article.title : null;
      const span = spans.get(article.slug);
      return {
        article,
        year,
        events: year ? (years.get(year) ?? 0) : (span?.count ?? 0),
        from:
          year ?? span?.from ?? article.title.match(/\b\d{4}\b/)?.[0] ?? "~",
      };
    })
    .sort((a, b) =>
      a.from === b.from
        ? byTitle(a.article, b.article)
        : a.from < b.from
          ? -1
          : 1,
    )
    .map(({ article, year, events: count }) => ({
      article,
      year,
      events: count,
    }));
}

/** Changes under the New York day they were made, newest first. */
export function byDay<T extends { at: string }>(
  changes: readonly T[],
): { day: string; changes: T[] }[] {
  const days = new Map<string, T[]>();
  for (const change of [...changes].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  )) {
    const day = easternDay(change.at);
    days.set(day, [...(days.get(day) ?? []), change]);
  }
  return [...days].map(([day, found]) => ({ day, changes: found }));
}

const START: readonly WikiKind[] = ["person", "project", "place", "topic"];
/** One well-connected open article of each main kind. */
export function startHere(
  articles: readonly WikiSummary[],
  counts: ReadonlyMap<string, number>,
): WikiSummary[] {
  const open = articles
    .filter(({ tier, slug }) => tier !== "intimate" && counts.get(slug))
    .sort(byLinks(counts));
  return START.flatMap((kind) => {
    const found = open.find((article) => article.kind === kind);
    return found ? [found] : [];
  });
}

/** A readable name for an article nobody has written. */
export function nameOfSlug(slug: string): string {
  const words = slug.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Article counts and other figures, with their noun. */
export const counted = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
