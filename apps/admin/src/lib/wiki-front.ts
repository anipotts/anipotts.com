import type { WikiEvent, WikiKind, WikiSummary } from "./private-reader-wiki";
import { wikiDate, wikiSlug } from "./wiki-text";

/**
 * What the encyclopedia's front page and directories work out from the index:
 * who links to whom and the orders things are listed in.
 * Every function takes the articles or events that may show, so a
 * covered article never counts toward anything here.
 */

const ZONE = "America/New_York";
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

export const weekdayOf = (day: string) => weekday.format(dayStart(day));
/** "2026-12-25" as "December 25". */
export const monthDay = (day: string) => wikiDate(day).replace(/, \d+$/, "");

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

/** The last thing that happened in each article, up to `today`. This says how
 * recent an article's subject is; when its text was edited does not. */
export function latestEvents(
  events: readonly WikiEvent[],
  today: string,
): Map<string, WikiEvent> {
  const latest = new Map<string, WikiEvent>();
  for (const event of events) {
    if (event.at > today) continue;
    const found = latest.get(event.slug);
    if (!found || event.at >= found.at) latest.set(event.slug, event);
  }
  return latest;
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

/** A readable name for an article nobody has written. */
export function nameOfSlug(slug: string): string {
  const words = slug.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Article counts and other figures, with their noun. */
export const counted = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
