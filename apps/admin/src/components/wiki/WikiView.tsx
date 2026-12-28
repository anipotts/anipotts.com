import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@astryxdesign/core/Button";
import {
  ArrowClockwiseIcon,
  ClockCounterClockwiseIcon,
  EyeSlashIcon,
  GraphIcon,
  ListBulletsIcon,
  TimerIcon,
  type Icon,
} from "@phosphor-icons/react";
import { useHidePrivate } from "../../lib/hide-private";
import { WIKI_PATH, type KnowledgeRoute } from "../../lib/data-routes";
import {
  type WikiIndex,
  type WikiReader,
  type WikiTier,
} from "../../lib/private-reader-wiki";
import {
  wikiPlace,
  wikiSpecialHref,
  type WikiPlace,
} from "../../lib/wiki-routes";
import { easternDay, latestEvents } from "../../lib/wiki-front";
import type { DataNavigate } from "../data/DataNotices";
import {
  Loading,
  LoadingMeta,
  LoadingTitle,
  PartDown,
  StateNotice,
  StickyBar,
  WorkspacePage,
} from "../workspace/Workspace";
import {
  useWikiHead,
  WikiContext,
  WikiHeadContext,
  type Wiki,
  type WikiHead,
  type WikiList,
} from "./context";
import { WikiArticle } from "./WikiArticle";
import {
  showCurrent,
  WikiCategories,
  WikiCategory,
  WikiPortal,
  WikiRecent,
} from "./WikiDirectory";
import { WikiMain } from "./WikiMain";
import { WikiMap } from "./WikiMap";
import { WikiSearch, WikiSearchBox } from "./WikiSearch";
import {
  isWikiArticle,
  wikiParent,
  wikiPlaceTitle,
  WikiSearchShape,
  WikiShape,
} from "./WikiShapes";
import { WikiTimeline } from "./WikiTimeline";
import "./wiki.css";

const NAV: { href: string; label: string; icon: Icon; page: string }[] = [
  {
    href: WIKI_PATH,
    label: "Articles",
    icon: ListBulletsIcon,
    page: "main",
  },
  {
    href: wikiSpecialHref("timeline"),
    label: "Timeline",
    icon: TimerIcon,
    page: "timeline",
  },
  {
    href: wikiSpecialHref("map"),
    label: "Map",
    icon: GraphIcon,
    page: "map",
  },
  {
    href: wikiSpecialHref("recent"),
    label: "Changes",
    icon: ClockCounterClockwiseIcon,
    page: "recent",
  },
];

/** The wiki's own pages. */
export function WikiNav({ page: current }: { page: WikiPlace["page"] }) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => showCurrent(nav.current), [current]);
  return (
    <nav ref={nav} aria-label="Wiki" className="wiki-nav">
      {NAV.map(({ href, label, icon: Glyph, page }) => (
        <a
          key={href}
          href={href}
          aria-current={
            current === page || (current === "all" && page === "main")
              ? "page"
              : undefined
          }
        >
          <Glyph weight="regular" aria-hidden="true" />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

function Nowhere() {
  useWikiHead({ title: "Wiki" });
  return (
    <StateNotice
      kind="empty"
      title="No page at this address"
      action={<a href={WIKI_PATH}>All articles</a>}
    />
  );
}

function Place({ place }: { place: WikiPlace }) {
  switch (place.page) {
    case "main":
    case "all":
      return <WikiMain />;
    case "article":
      return <WikiArticle key={place.slug} slug={place.slug} />;
    case "category":
      return <WikiCategory key={place.id} id={place.id} />;
    case "portal":
      return <WikiPortal key={place.kind} kind={place.kind} />;
    case "categories":
      return <WikiCategories />;
    case "recent":
      return <WikiRecent />;
    case "search":
      return <WikiSearch />;
    case "timeline":
      return <WikiTimeline />;
    case "map":
      return <WikiMap />;
    default:
      return <Nowhere />;
  }
}

/** The pages to find things from: a field as wide as the page, and no line
 * under the title. */
const FINDING = new Set<WikiPlace["page"]>(["main", "all", "search"]);

/** A wiki page before its index is read, or when it cannot be: the title,
 * the bar and the page's shape in `children`. */
export function WikiWaiting({
  route,
  badge,
  children,
}: {
  route: KnowledgeRoute;
  badge?: ReactNode;
  children: ReactNode;
}) {
  const place = wikiPlace(route);
  const isArticle = isWikiArticle(place);
  return (
    <div className="wiki" data-page={place.page}>
      <WorkspacePage
        title={isArticle ? "Article" : wikiPlaceTitle(place)}
        titleContent={isArticle ? <LoadingTitle label="Article" /> : undefined}
        parent={wikiParent(place)}
        meta={
          FINDING.has(place.page) || isArticle ? undefined : <LoadingMeta />
        }
        badge={badge}
      >
        <div className="wiki-bar">
          <WikiSearchShape />
          <WikiNav page={place.page} />
        </div>
        {children}
      </WorkspacePage>
    </div>
  );
}

/** The encyclopedia. It holds the index in memory for as long as it is
 * mounted, and every page below reads from it. */
export function WikiView({
  reader,
  route,
  navigate,
  badge,
  failureTitle,
  fallback,
}: {
  reader: WikiReader;
  route: KnowledgeRoute;
  navigate: DataNavigate;
  badge?: ReactNode;
  failureTitle: (error: unknown) => string;
  /** Drawn instead when the reader does not serve articles yet. */
  fallback?: (error: unknown) => ReactNode;
}) {
  const [index, setIndex] = useState<WikiIndex | null>(null);
  const [error, setError] = useState<{ cause: unknown } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [head, setHead] = useState<WikiHead>({
    title: wikiPlaceTitle(wikiPlace(route)),
  });
  const revealed = !useHidePrivate();
  const pendingAnchor = useRef<string | null>(null);
  const list = useRef<WikiList>({
    kinds: new Set(),
    year: null,
    sort: { key: "title", direction: "asc" },
  });
  useEffect(() => {
    const abort = new AbortController();
    setError(null);
    reader.index(abort.signal).then(
      (found) => !abort.signal.aborted && setIndex(found),
      (cause: unknown) => !abort.signal.aborted && setError({ cause }),
    );
    return () => abort.abort();
  }, [reader, attempt]);
  const shows = useCallback(
    (tier: WikiTier) => revealed || tier !== "intimate",
    [revealed],
  );
  const wiki = useMemo<Wiki | null>(() => {
    if (!index) return null;
    const bySlug = new Map(index.articles.map((item) => [item.slug, item]));
    const open = (slug: string) => shows(bySlug.get(slug)!.tier);
    const events = index.events.filter(
      ({ tier, slug }) => shows(tier) && open(slug),
    );
    return {
      index,
      bySlug,
      reader,
      navigate,
      revealed,
      shows,
      articles: index.articles.filter(({ tier }) => shows(tier)),
      events,
      latest: latestEvents(events, easternDay(new Date())),
      pendingAnchor,
      list,
    };
  }, [index, reader, navigate, revealed, shows]);
  const place = wikiPlace(route);
  const replaced = error && fallback?.(error.cause);
  if (replaced) return replaced;
  if (!wiki)
    return (
      <WikiWaiting route={route} badge={badge}>
        {error ? (
          <PartDown
            title={failureTitle(error.cause)}
            action={
              <Button
                label="Try again"
                size="sm"
                variant="secondary"
                icon={
                  <ArrowClockwiseIcon weight="regular" aria-hidden="true" />
                }
                onClick={() => setAttempt((n) => n + 1)}
              />
            }
          >
            <WikiShape place={place} />
          </PartDown>
        ) : (
          <Loading label="wiki">
            <WikiShape place={place} />
          </Loading>
        )}
      </WikiWaiting>
    );
  return (
    <div className="wiki" data-page={place.page}>
      <WorkspacePage
        title={head.title}
        parent={wikiParent(place)}
        count={head.count}
        countNoun={head.noun}
        meta={head.meta}
        badge={badge}
      >
        <WikiContext.Provider value={wiki}>
          <WikiHeadContext.Provider value={setHead}>
            <StickyBar isSticky={FINDING.has(place.page)}>
              <div className="wiki-bar">
                <WikiSearchBox />
                <WikiNav page={place.page} />
              </div>
            </StickyBar>
            <Place place={place} />
          </WikiHeadContext.Provider>
        </WikiContext.Provider>
      </WorkspacePage>
    </div>
  );
}
