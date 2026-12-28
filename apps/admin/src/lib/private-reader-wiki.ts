import {
  PRIVATE_READER_BOUNDS,
  PRIVATE_READER_ROUTES,
  PrivateReaderError,
  readerFetch,
  type BearerSource,
} from "./private-reader-fetch";
import { ISO_INSTANT, strictReaders } from "./strict-json";

/**
 * The encyclopedia: written articles that System compiles from Markdown on
 * ap-mini and serves through the Data session (`data:read`), in the same
 * personal_context_data_v1 envelope as records:
 *
 * - `GET /v1/data/wiki` is the index: every article's summary, dated events,
 *   facts, recent revisions and wanted pages;
 * - `GET /v1/data/wiki/pages/<slug>` is one article;
 * - `GET /v1/data/wiki/search?q=` is full text search by section.
 *
 * `tier` is a label. An intimate article, section or event is sent with the
 * rest, and the interface keeps it covered until the owner shows it. The
 * parsers are strict: a reply outside the contract is refused whole. A field
 * this version does not know is dropped and only its name is logged
 * (lib/strict-json.ts).
 */
export const WIKI_KINDS = {
  person: { label: "People", one: "Person" },
  organization: { label: "Organizations", one: "Organization" },
  project: { label: "Projects", one: "Project" },
  work: { label: "Works", one: "Work" },
  place: { label: "Places", one: "Place" },
  event: { label: "Events", one: "Event" },
  era: { label: "Years and eras", one: "Era" },
  topic: { label: "Topics", one: "Topic" },
  system: { label: "Systems", one: "System" },
} as const;
export type WikiKind = keyof typeof WIKI_KINDS;
export const WIKI_KIND_LIST = Object.keys(WIKI_KINDS) as WikiKind[];

export type WikiTier = "open" | "restricted" | "intimate";

export type WikiSummary = {
  slug: string;
  title: string;
  kind: WikiKind;
  tier: WikiTier;
  description: string;
  aliases: string[];
  categories: string[];
  words: number;
  updatedAt: string;
  featured: boolean;
  /** Slugs of the articles this one links to. */
  links: string[];
};
/** `at` is a year, a month or a day: "2025", "2025-08" or "2025-08-14". */
export type WikiEvent = {
  at: string;
  text: string;
  tier: WikiTier;
  slug: string;
};
export type WikiFact = { text: string; tier: WikiTier; slug: string };
export type WikiRevision = {
  at: string;
  summary: string;
  added: number;
  removed: number;
};
export type WikiIndex = {
  builtAt: string;
  stats: { articles: number; words: number; links: number; references: number };
  articles: WikiSummary[];
  events: WikiEvent[];
  facts: WikiFact[];
  recent: (WikiRevision & { slug: string })[];
  wanted: { slug: string; count: number }[];
};
export type WikiReference = {
  id: string;
  title: string;
  recordId: string | null;
  path: string | null;
  host: string | null;
  at: string | null;
  note: string | null;
};
export type WikiPage = Omit<WikiSummary, "featured" | "links"> & {
  /** In the order the body first cites them; the number shown is index + 1. */
  references: WikiReference[];
  hatnote: string | null;
  infobox: {
    heading: string | null;
    rows: { label: string; value: string }[];
  }[];
  timeline: Omit<WikiEvent, "slug">[];
  /** Markdown, read by lib/wiki-text.ts. */
  body: string;
  seeAlso: string[];
  revisions: WikiRevision[];
  backlinks: string[];
  /** Linked slugs that have no article. */
  missing: string[];
};
export type WikiHit = {
  slug: string;
  title: string;
  section: string | null;
  tier: WikiTier;
  snippet: string;
};

/** Everything the encyclopedia reads. `page` answers null for no article. */
export type WikiReader = {
  index(signal?: AbortSignal): Promise<WikiIndex>;
  page(slug: string, signal?: AbortSignal): Promise<WikiPage | null>;
  search(q: string, signal?: AbortSignal): Promise<WikiHit[]>;
};

/** A reply that breaks the contract. It never carries the reply's text. */
export class WikiContractError extends Error {
  constructor() {
    super("Wiki reply outside the contract");
    this.name = "WikiContractError";
  }
}

const fail = (): never => {
  throw new WikiContractError();
};
const { fields, matching, time } = strictReaders("wiki", fail);

const SLUG = PRIVATE_READER_BOUNDS.wikiSlug;
const WHEN = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
const MANY = 5000;

function text(value: unknown, max: number, empty = false): string {
  return typeof value === "string" &&
    value.length <= max &&
    (empty || value.trim())
    ? value
    : fail();
}
function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fail();
}
function list<T>(
  value: unknown,
  max: number,
  read: (entry: unknown) => T,
): T[] {
  return Array.isArray(value) && value.length <= max ? value.map(read) : fail();
}
const nullable = <T>(value: unknown, read: (value: unknown) => T) =>
  value === null ? null : read(value);
const slug = (value: unknown) => matching(value, SLUG);
const slugs = (value: unknown) => list(value, MANY, slug);
const when = (value: unknown) => matching(value, WHEN);
const kind = (value: unknown): WikiKind =>
  typeof value === "string" && Object.hasOwn(WIKI_KINDS, value)
    ? (value as WikiKind)
    : fail();
const tier = (value: unknown): WikiTier =>
  value === "open" || value === "restricted" || value === "intimate"
    ? value
    : fail();
const flag = (value: unknown): boolean =>
  typeof value === "boolean" ? value : fail();

function envelopeData(value: unknown): unknown {
  const envelope = fields(value, ["data", "response_observed_at", "schema"]);
  if (envelope.schema !== "personal_context_data_v1") fail();
  time(envelope.response_observed_at, ISO_INSTANT);
  return envelope.data;
}

/** A change is saved as a commit, and its "docs(wiki):" is no news here. */
const changeWords = (summary: string): string => {
  const words = summary.replace(/^[a-z]+(?:\([^)]*\))?!?:\s+(?=\S)/, "");
  return words === summary ? summary : words[0]!.toUpperCase() + words.slice(1);
};

const REVISION = ["at", "summary", "added", "removed"];
const revision = (item: Record<string, unknown>): WikiRevision => ({
  at: time(item.at, ISO_INSTANT),
  summary: changeWords(text(item.summary, 200)),
  added: count(item.added),
  removed: count(item.removed),
});

const SHARED = [
  "slug",
  "title",
  "kind",
  "tier",
  "description",
  "aliases",
  "categories",
  "words",
  "updated_at",
];
const shared = (item: Record<string, unknown>) => ({
  slug: slug(item.slug),
  title: text(item.title, 200),
  kind: kind(item.kind),
  tier: tier(item.tier),
  description: text(item.description, 200),
  aliases: list(item.aliases, 30, (entry) => text(entry, 120)),
  categories: list(item.categories, 20, (entry) => text(entry, 80)),
  words: count(item.words),
  updatedAt: time(item.updated_at, ISO_INSTANT),
});

export function parseWikiIndex(value: unknown): WikiIndex {
  const data = fields(envelopeData(value), [
    "built_at",
    "stats",
    "articles",
    "events",
    "facts",
    "recent",
    "wanted",
  ]);
  const stats = fields(data.stats, [
    "articles",
    "words",
    "links",
    "references",
  ]);
  const articles = list(data.articles, 2000, (entry): WikiSummary => {
    const item = fields(entry, [...SHARED, "featured", "links"]);
    return {
      ...shared(item),
      featured: flag(item.featured),
      links: slugs(item.links),
    };
  });
  const known = new Set(articles.map((article) => article.slug));
  if (known.size !== articles.length) fail();
  const article = (value: unknown) => {
    const found = slug(value);
    return known.has(found) ? found : fail();
  };
  return {
    builtAt: time(data.built_at, ISO_INSTANT),
    stats: {
      articles: count(stats.articles),
      words: count(stats.words),
      links: count(stats.links),
      references: count(stats.references),
    },
    articles,
    events: list(data.events, 50_000, (entry) => {
      const item = fields(entry, ["at", "text", "tier", "slug"]);
      return {
        at: when(item.at),
        text: text(item.text, 400),
        tier: tier(item.tier),
        slug: article(item.slug),
      };
    }),
    facts: list(data.facts, 20_000, (entry) => {
      const item = fields(entry, ["text", "tier", "slug"]);
      return {
        text: text(item.text, 2000),
        tier: tier(item.tier),
        slug: article(item.slug),
      };
    }),
    recent: list(data.recent, 60, (entry) => {
      const item = fields(entry, [...REVISION, "slug"]);
      return { ...revision(item), slug: article(item.slug) };
    }),
    wanted: list(data.wanted, 100, (entry) => {
      const item = fields(entry, ["slug", "count"]);
      return { slug: slug(item.slug), count: count(item.count) };
    }),
  };
}

export function parseWikiPage(value: unknown, wanted?: string): WikiPage {
  const item = fields(envelopeData(value), [
    ...SHARED,
    "references",
    "hatnote",
    "infobox",
    "timeline",
    "body",
    "see_also",
    "revisions",
    "backlinks",
    "missing",
  ]);
  const page = shared(item);
  if (wanted !== undefined && page.slug !== wanted) fail();
  return {
    ...page,
    references: list(item.references, 300, (entry) => {
      const source = fields(entry, [
        "id",
        "title",
        "record_id",
        "path",
        "host",
        "at",
        "note",
      ]);
      return {
        id: matching(source.id, /^[a-z0-9-]{1,40}$/),
        title: text(source.title, 300),
        recordId: nullable(source.record_id, (id) =>
          matching(id, PRIVATE_READER_BOUNDS.recordId),
        ),
        path: nullable(source.path, (path) => text(path, 500)),
        host: nullable(source.host, (host) => text(host, 40)),
        at: nullable(source.at, when),
        note: nullable(source.note, (note) => text(note, 500)),
      };
    }),
    // Resolved links make a field longer than the words its author wrote.
    hatnote: nullable(item.hatnote, (hatnote) => text(hatnote, 4000)),
    infobox: list(item.infobox, 12, (entry) => {
      const group = fields(entry, ["heading", "rows"]);
      return {
        heading: nullable(group.heading, (heading) => text(heading, 80)),
        rows: list(group.rows, 40, (row) => {
          const pair = fields(row, ["label", "value"]);
          return { label: text(pair.label, 60), value: text(pair.value, 6000) };
        }),
      };
    }),
    timeline: list(item.timeline, 200, (entry) => {
      const event = fields(entry, ["at", "text", "tier"]);
      return {
        at: when(event.at),
        text: text(event.text, 4000),
        tier: tier(event.tier),
      };
    }),
    body: text(item.body, 700 * 1024),
    seeAlso: slugs(item.see_also),
    revisions: list(item.revisions, 100, (entry) =>
      revision(fields(entry, REVISION)),
    ),
    backlinks: slugs(item.backlinks),
    missing: slugs(item.missing),
  };
}

export function parseWikiHits(value: unknown): WikiHit[] {
  return list(envelopeData(value), 40, (entry) => {
    const item = fields(entry, ["slug", "title", "section", "tier", "snippet"]);
    return {
      slug: slug(item.slug),
      title: text(item.title, 200),
      section: nullable(item.section, (section) => text(section, 1000)),
      tier: tier(item.tier),
      snippet: text(item.snippet, 1000, true),
    };
  });
}

export function wikiPagePath(value: string): string {
  if (!SLUG.test(value)) throw new Error("Invalid article");
  return `${PRIVATE_READER_ROUTES.wikiPage}${value}`;
}

export function wikiSearchPath(q: string): string {
  const query = q.trim();
  if (!query || query.length > PRIVATE_READER_BOUNDS.wikiQueryMax)
    throw new Error("Invalid query");
  return `${PRIVATE_READER_ROUTES.wikiSearch}?${new URLSearchParams({ q: query })}`;
}

/** The reader over the Data session's credential. */
export function createPrivateWikiReader(
  session: BearerSource,
  options: { fetch?: typeof fetch } = {},
): WikiReader {
  const read = (path: string, signal?: AbortSignal) =>
    readerFetch(session, path, { fetch: options.fetch, signal });
  return {
    index: async (signal) =>
      parseWikiIndex(await read(PRIVATE_READER_ROUTES.wiki, signal)),
    async page(value, signal) {
      try {
        return parseWikiPage(await read(wikiPagePath(value), signal), value);
      } catch (error) {
        if (
          error instanceof PrivateReaderError &&
          error.failure === "not_found"
        )
          return null;
        throw error;
      }
    },
    search: async (q, signal) =>
      parseWikiHits(await read(wikiSearchPath(q), signal)),
  };
}

/** The synthetic development wiki, in the contract's own shape. */
export type WikiFixture = {
  index: unknown;
  pages: Record<string, unknown>;
};

/** Development only: the fixture answers through the same strict parsers. */
export function createFixtureWikiReader(fixture: WikiFixture): WikiReader {
  const envelope = (data: unknown) => ({
    schema: "personal_context_data_v1",
    response_observed_at: new Date().toISOString(),
    data,
  });
  const page = async (value: string) =>
    Object.hasOwn(fixture.pages, value)
      ? parseWikiPage(envelope(fixture.pages[value]), value)
      : null;
  return {
    index: async () => parseWikiIndex(envelope(fixture.index)),
    page,
    async search(q) {
      const needle = q.trim().toLowerCase();
      const hits: WikiHit[] = [];
      for (const key of Object.keys(fixture.pages)) {
        const found = (await page(key))!;
        const prose = found.body.replace(
          /\[\[[^\]|]+\|([^\]]+)\]\]|\[\^[^\]]+\]|[*#>`]/g,
          "$1",
        );
        const at = `${found.title} ${prose}`.toLowerCase().indexOf(needle);
        if (at < 0) continue;
        const from = Math.max(0, at - found.title.length - 60);
        const start = from && prose.indexOf(" ", from) + 1;
        hits.push({
          slug: found.slug,
          title: found.title,
          section: null,
          // The body can hold a private section, so a match in it is private.
          tier: found.body.includes("{intimate}") ? "intimate" : found.tier,
          snippet: prose
            .slice(start, start + 200)
            .replace(/\s+/g, " ")
            .trim(),
        });
      }
      return hits.slice(0, 40);
    },
  };
}
