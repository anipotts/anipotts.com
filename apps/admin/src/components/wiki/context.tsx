import {
  createContext,
  useContext,
  useLayoutEffect,
  type RefObject,
} from "react";
import type {
  WikiEvent,
  WikiIndex,
  WikiKind,
  WikiReader,
  WikiSummary,
  WikiTier,
} from "../../lib/private-reader-wiki";
import type { DataNavigate } from "../data/DataNotices";
import type { ArticleSort } from "./WikiTable";

/** How the first page's list is narrowed and sorted. */
export type WikiList = {
  kinds: ReadonlySet<WikiKind>;
  year: string | null;
  sort: ArticleSort;
};

/** What every encyclopedia page shares. */
export type Wiki = {
  index: WikiIndex;
  bySlug: ReadonlyMap<string, WikiSummary>;
  reader: WikiReader;
  navigate: DataNavigate;
  /** False while "Hide private" is on. Lists then leave intimate articles,
   * and events out, and a page says only that something is private. */
  revealed: boolean;
  /** The index's articles and events that may show right now. */
  articles: readonly WikiSummary[];
  events: readonly WikiEvent[];
  /** The last thing that has happened in each of those articles. */
  latest: ReadonlyMap<string, WikiEvent>;
  shows: (tier: WikiTier) => boolean;
  /** The section to scroll to once the next article has drawn. */
  pendingAnchor: RefObject<string | null>;
  /** The first page's list, kept while other pages show. */
  list: RefObject<WikiList>;
};

export const WikiContext = createContext<Wiki | null>(null);

export function useWiki(): Wiki {
  const wiki = useContext(WikiContext);
  if (!wiki) throw new Error("Wiki context is missing");
  return wiki;
}

/** The page's title line. The frame around every wiki page draws it, so the
 * search field below it stays put from page to page. */
export type WikiHead = {
  title: string;
  count?: number;
  noun?: readonly [string, string];
  meta?: string;
};
export const WikiHeadContext = createContext<(head: WikiHead) => void>(
  () => {},
);

export function useWikiHead({ title, count, noun, meta }: WikiHead) {
  const show = useContext(WikiHeadContext);
  const [one, many] = noun ?? ["article", "articles"];
  // Before the browser paints, so the last page's title never shows here.
  useLayoutEffect(
    () => show({ title, count, noun: [one, many], meta }),
    [show, title, count, one, many, meta],
  );
}
