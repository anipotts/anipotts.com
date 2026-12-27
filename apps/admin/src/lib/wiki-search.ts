import type {
  WikiEvent,
  WikiHit,
  WikiKind,
  WikiSummary,
} from "./private-reader-wiki";
import { parseWikiInline, wikiDate, wikiPlain } from "./wiki-text";

/** Letters NFKD leaves whole. */
const LETTERS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  þ: "th",
  ı: "i",
};
const foldChar = (char: string) =>
  char
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[ßæœøđðłþı]/g, (letter) => LETTERS[letter]!);

/** Text without case, accents or punctuation, one space between words. */
export function foldWiki(text: string): string {
  return foldChar(text)
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Edits between two words, a swap of neighbors counting as one. Stops
 * counting past `max`. */
function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(
        last[j]! + 1,
        row[j - 1]! + 1,
        last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1] &&
        cost > before[j - 2]!
      )
        cost = before[j - 2]! + 1;
      row.push(cost);
    }
    if (Math.min(...row) > max) return max + 1;
    before = last;
    last = row;
  }
  return last[b.length]!;
}

/** Whether `typed` reads as `word`, or as its start, with a typo or two. The
 * first letter has to be right, or short words match nearly everything. */
export function near(typed: string, word: string): boolean {
  if (typed.length < 4 || typed[0] !== word[0]) return false;
  const max = typed.length < 8 ? 1 : 2;
  if (edits(typed, word, max) <= max) return true;
  for (let end = typed.length - 1; end <= typed.length + 1; end++)
    if (end < word.length && edits(typed, word.slice(0, end), max) <= max)
      return true;
  return false;
}

type Entry = {
  article: WikiSummary;
  title: string;
  aliases: string[];
  description: string;
  backlinks: number;
};
export type WikiTitleIndex = readonly Entry[];
export type WikiTitleMatch = {
  article: WikiSummary;
  score: number;
  /** The other name that matched, when the title did not. */
  alias: string | null;
};

export function wikiTitleIndex(
  articles: readonly WikiSummary[],
): WikiTitleIndex {
  const backlinks = new Map<string, number>();
  for (const { links } of articles)
    for (const slug of new Set(links))
      backlinks.set(slug, (backlinks.get(slug) ?? 0) + 1);
  return articles.map((article) => ({
    article,
    title: foldWiki(article.title),
    aliases: article.aliases.map(foldWiki),
    description: foldWiki(article.description),
    backlinks: backlinks.get(article.slug) ?? 0,
  }));
}

/** From here up, the name itself is what was typed. */
export const WIKI_NAME_SCORE = 500;

const startsWord = (text: string, token: string) =>
  text.startsWith(token) || text.includes(` ${token}`);

/** How well one name answers the query: exact, its start, its words. */
function nameScore(name: string, query: string, tokens: string[]): number {
  if (name === query) return 1000;
  if (name.startsWith(query)) return 900;
  if (tokens.every((token) => startsWord(name, token))) return 800;
  return 0;
}

/** Titles, other names and descriptions that match, best first. */
export function matchWikiTitles(
  index: WikiTitleIndex,
  typed: string,
  limit = Infinity,
): WikiTitleMatch[] {
  const query = foldWiki(typed);
  if (!query) return [];
  const tokens = query.split(" ");
  const found: (WikiTitleMatch & { entry: Entry })[] = [];
  for (const entry of index) {
    const { title, aliases, description, article } = entry;
    let score = nameScore(title, query, tokens);
    let alias: string | null = null;
    aliases.forEach((name, at) => {
      // Another name counts for less than the same match in the title.
      const other = nameScore(name, query, tokens) - 250;
      if (other > score) {
        score = other;
        alias = article.aliases[at]!;
      }
    });
    if (!score) {
      const names = [title, ...aliases].join(" ");
      const words = names.split(" ");
      if (query.length > 2 && title.includes(query)) score = 450;
      else if (
        tokens.every(
          (token) => startsWord(names, token) || startsWord(description, token),
        )
      )
        score = 400;
      else if (
        tokens.every(
          (token) =>
            startsWord(names, token) || words.some((word) => near(token, word)),
        )
      )
        score = 300;
    }
    if (score) found.push({ article, score, alias, entry });
  }
  return found
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.entry.backlinks - a.entry.backlinks ||
        a.article.title.length - b.article.title.length ||
        a.article.title.localeCompare(b.article.title),
    )
    .slice(0, limit)
    .map(({ article, score, alias }) => ({ article, score, alias }));
}

/** The article whose title or other name is exactly what was typed. */
export function exactWikiTitle(
  index: WikiTitleIndex,
  typed: string,
): WikiSummary | null {
  const query = foldWiki(typed);
  if (!query) return null;
  return (
    (
      index.find(({ title }) => title === query) ??
      index.find(({ aliases }) => aliases.includes(query)) ??
      null
    )?.article ?? null
  );
}

/** Text in runs, with the words a query names marked. */
export function markWikiWords(
  text: string,
  typed: string,
): { text: string; hit: boolean }[] {
  const tokens = foldWiki(typed).split(" ").filter(Boolean);
  if (!tokens.length || !text) return text ? [{ text, hit: false }] : [];
  // Folding can change a letter's length, so each folded letter keeps the
  // place it came from.
  let folded = "";
  const from: number[] = [];
  let at = 0;
  for (const char of text) {
    for (const letter of foldChar(char)) {
      folded += letter;
      from.push(at);
    }
    at += char.length;
  }
  from.push(text.length);
  const marked = new Uint8Array(text.length);
  const word = /[\p{L}\p{N}]/u;
  for (const token of tokens)
    for (
      let start = folded.indexOf(token);
      start >= 0;
      start = folded.indexOf(token, start + 1)
    )
      if (!start || !word.test(folded[start - 1]!))
        marked.fill(1, from[start], from[start + token.length]);
  const runs: { text: string; hit: boolean }[] = [];
  for (let start = 0, end = 1; end <= text.length; end++)
    if (end === text.length || marked[end] !== marked[start]) {
      runs.push({ text: text.slice(start, end), hit: Boolean(marked[start]) });
      start = end;
    }
  return runs;
}

export type WikiResult = {
  article: WikiSummary;
  alias: string | null;
  passages: { section: string | null; snippet: string }[];
};
export type WikiResults = {
  results: WikiResult[];
  /** Matches left out because they are covered. */
  hidden: number;
};

const plain = (text: string) => wikiPlain(parseWikiInline(text)).trim();

/**
 * One list from the title matches and the reader's hits: names that match
 * first, then text in the reader's order, then looser title matches. A
 * covered hit is counted and nothing more.
 */
export function mergeWikiResults(
  titles: readonly WikiTitleMatch[],
  hits: readonly WikiHit[],
  bySlug: ReadonlyMap<string, WikiSummary>,
  revealed: boolean,
): WikiResults {
  const results = new Map<string, WikiResult>();
  const add = (article: WikiSummary, alias: string | null = null) => {
    const known = results.get(article.slug);
    if (known) return known;
    const result: WikiResult = { article, alias, passages: [] };
    results.set(article.slug, result);
    return result;
  };
  const names = titles.filter(({ score }) => score >= WIKI_NAME_SCORE);
  for (const { article, alias } of names) add(article, alias);
  let hidden = 0;
  for (const hit of hits) {
    const article = bySlug.get(hit.slug);
    if (!article) continue;
    if (!revealed && (hit.tier === "intimate" || article.tier === "intimate")) {
      hidden += 1;
      continue;
    }
    const result = add(article);
    const passage = {
      section: hit.section && plain(hit.section),
      snippet: plain(hit.snippet),
    };
    if (
      passage.snippet &&
      !result.passages.some(({ snippet }) => snippet === passage.snippet)
    )
      result.passages.push(passage);
  }
  for (const { article, alias } of titles) add(article, alias);
  return { results: [...results.values()], hidden };
}

export function countWikiKinds(
  articles: readonly { kind: WikiKind }[],
): Map<WikiKind, number> {
  const counts = new Map<WikiKind, number>();
  for (const { kind } of articles)
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return counts;
}

/** Words a question is built from, which no article is about. */
const FILLER = new Set(
  (
    "a about all am an and any are at be been by did do does for from had has " +
    "have how i in is it its me my of on or our that the their them they this " +
    "to was we were what when where which who whom whose why with you your"
  ).split(" "),
);

/** What a question is about: "who helped with the garden" asks for "helped
 * garden". Words with nothing else in them stay as typed. */
export function wikiKeywords(typed: string): string {
  const words = typed.trim().split(/\s+/);
  const kept = words.filter((word) => !FILLER.has(foldWiki(word)));
  return (kept.length ? kept : words).join(" ");
}

export type WikiConnection = { article: WikiSummary; count: number };

/** What the results have in common: articles outside them that at least two
 * link to or are linked from. A year links to all of its articles, so years
 * say nothing here. */
export function connectWikiResults(
  results: readonly WikiSummary[],
  articles: readonly WikiSummary[],
  limit = 6,
): WikiConnection[] {
  const inside = new Map(
    results.map(({ slug, links }) => [slug, new Set(links)]),
  );
  return articles
    .filter(({ slug, kind }) => !inside.has(slug) && kind !== "era")
    .map((article) => {
      const out = new Set(article.links);
      const count = [...inside].filter(
        ([slug, links]) => links.has(article.slug) || out.has(slug),
      ).length;
      return { article, count };
    })
    .filter(({ count }) => count > 1)
    .sort(
      (a, b) =>
        b.count - a.count ||
        // The one tied to little else says more about these results.
        a.article.links.length - b.article.links.length ||
        a.article.title.localeCompare(b.article.title),
    )
    .slice(0, limit);
}

/** Dated events that name every word, newest first. A year or a month in the
 * query matches the event's date. */
export function matchWikiEvents(
  events: readonly WikiEvent[],
  typed: string,
  limit = 6,
): WikiEvent[] {
  const tokens = foldWiki(typed).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const seen = new Set<string>();
  return events
    .filter((event) => {
      const said = foldWiki(`${plain(event.text)} ${wikiDate(event.at)}`);
      const key = `${event.at} ${said}`;
      if (seen.has(key) || !tokens.every((token) => startsWord(said, token)))
        return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, limit);
}
