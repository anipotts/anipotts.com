import { foldWiki, near } from "../lib/wiki-search";

type AdminSearchDomain = "navigation" | "content" | "data" | "wiki" | "system";

export type AdminSearchResult = {
  id: string;
  label: string;
  domain: AdminSearchDomain;
  kind: string;
  currentFact: string;
  source: string;
  freshness: string;
  href: string;
  keywords: string[];
  projectIdentity?: import("../lib/project-identity").ProjectRecordIdentity;
  /** The glyph a provider leads its row with, over the palette's default. */
  icon?: import("@phosphor-icons/react").Icon;
};

type Folded = { label: string; names: string[]; words: string[] };
const folded = new WeakMap<AdminSearchResult, Folded>();

/** A row's words, folded once. The domain is not among them, and the source
 * only for a record, where it names an app: elsewhere it is the same for many
 * rows and would match nearly everything. */
function fold(row: AdminSearchResult): Folded {
  const known = folded.get(row);
  if (known) return known;
  const label = foldWiki(row.label);
  const names = row.keywords.map(foldWiki).filter(Boolean);
  const words = [
    ...new Set(
      [
        label,
        ...names,
        foldWiki(row.kind),
        foldWiki(row.currentFact),
        row.domain === "data" ? foldWiki(row.source) : "",
      ]
        .join(" ")
        .split(" ")
        .filter(Boolean),
    ),
  ];
  const made = { label, names, words };
  folded.set(row, made);
  return made;
}

/** How well a row answers: its name, another name, its other words, a typo. */
function score(row: AdminSearchResult, query: string, terms: string[]): number {
  const { label, names, words } = fold(row);
  const starts = (list: string[], term: string) =>
    list.some((word) => word.startsWith(term));
  const labelWords = label.split(" ");
  if (label === query) return 1000;
  if (label.startsWith(query)) return 900;
  if (terms.every((term) => starts(labelWords, term))) return 800;
  if (names.includes(query)) return 700;
  if (query.length > 2 && label.includes(query)) return 500;
  if (terms.every((term) => starts(words, term))) return 400;
  // A typo is forgiven in a name alone. Some rows carry a summary among their
  // other names, and long text comes close to nearly anything.
  const nearby = [label, ...names]
    .map((name) => name.split(" "))
    .filter((name, at) => at === 0 || name.length <= 4)
    .flat();
  if (
    terms.every(
      (term) => starts(words, term) || nearby.some((word) => near(term, word)),
    )
  )
    return 200;
  return 0;
}

/** The rows that answer a query, best first. With no query, the first ones. */
export function searchAdminResults<Row extends AdminSearchResult>(
  rows: readonly Row[],
  typed: string,
  limit = 24,
): Row[] {
  const query = foldWiki(typed);
  if (!query) return typed.trim() ? [] : rows.slice(0, 12);
  const terms = query.split(" ");
  return rows
    .map((row) => {
      const points = score(row, query, terms);
      // Of two equal matches, the page comes before what is on it.
      const page = points && row.kind === "destination" ? 50 : 0;
      return { row, points: points + page };
    })
    .filter(({ points }) => points > 0)
    .sort(
      (a, b) => b.points - a.points || a.row.label.length - b.row.label.length,
    )
    .slice(0, limit)
    .map(({ row }) => row);
}
