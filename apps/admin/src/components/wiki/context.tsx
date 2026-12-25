import { createContext, useContext, type RefObject } from "react";
import type {
  WikiEvent,
  WikiFact,
  WikiIndex,
  WikiReader,
  WikiSummary,
  WikiTier,
} from "../../lib/private-reader-wiki";
import type { DataNavigate } from "../data/DataNotices";

/** What every encyclopedia page shares. */
export type Wiki = {
  index: WikiIndex;
  bySlug: ReadonlyMap<string, WikiSummary>;
  reader: WikiReader;
  navigate: DataNavigate;
  /** Intimate text is covered until the owner shows it, and covered again on
   * every load. Lists leave covered articles, events and facts out. */
  revealed: boolean;
  setRevealed: (revealed: boolean) => void;
  /** The index's articles, events and facts that may show right now. */
  articles: readonly WikiSummary[];
  events: readonly WikiEvent[];
  facts: readonly WikiFact[];
  shows: (tier: WikiTier) => boolean;
  /** The section to scroll to once the next article has drawn. */
  pendingAnchor: RefObject<string | null>;
};

export const WikiContext = createContext<Wiki | null>(null);

export function useWiki(): Wiki {
  const wiki = useContext(WikiContext);
  if (!wiki) throw new Error("Wiki context is missing");
  return wiki;
}
