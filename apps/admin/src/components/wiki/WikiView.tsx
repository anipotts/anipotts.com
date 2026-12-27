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
  HouseIcon,
  ListBulletsIcon,
  ShuffleIcon,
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
  wikiHref,
  wikiPlace,
  wikiSpecialHref,
  type WikiPlace,
} from "../../lib/wiki-routes";
import type { DataNavigate } from "../data/DataNotices";
import {
  Loading,
  LoadingMeta,
  LoadingSkeleton,
  LoadingTitle,
  PartDown,
  StateNotice,
  WorkspacePage,
} from "../workspace/Workspace";
import {
  useWikiHead,
  WikiContext,
  WikiHeadContext,
  type Wiki,
  type WikiHead,
} from "./context";
import { WikiArticle } from "./WikiArticle";
import {
  showCurrent,
  WikiAll,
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
  wikiPlaceTitle,
  WikiSearchShape,
  WikiShape,
} from "./WikiShapes";
import { WikiTimeline } from "./WikiTimeline";
import "./wiki.css";

const NAV: { href: string; label: string; icon: Icon; page: string }[] = [
  { href: WIKI_PATH, label: "Main page", icon: HouseIcon, page: "main" },
  {
    href: wikiSpecialHref("all"),
    label: "All articles",
    icon: ListBulletsIcon,
    page: "all",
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
    label: "Recent changes",
    icon: ClockCounterClockwiseIcon,
    page: "recent",
  },
  {
    href: wikiSpecialHref("random"),
    label: "Random article",
    icon: ShuffleIcon,
    page: "random",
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
          aria-current={current === page ? "page" : undefined}
        >
          <Glyph weight="regular" aria-hidden="true" />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

function Random({ wiki }: { wiki: Wiki }) {
  const { articles, navigate } = wiki;
  useWikiHead({ title: "Random article" });
  useEffect(() => {
    const pick = articles[Math.floor(Math.random() * articles.length)];
    navigate(pick ? wikiHref(pick.slug) : WIKI_PATH, { replace: true });
    // One pick for each visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <LoadingSkeleton label="random article" rows={3} columns={2} />;
}

function Nowhere() {
  useWikiHead({ title: "Wiki" });
  return (
    <StateNotice
      kind="empty"
      title="No page at this address"
      action={<a href={WIKI_PATH}>Main page</a>}
    />
  );
}

function Place({ place, wiki }: { place: WikiPlace; wiki: Wiki }) {
  switch (place.page) {
    case "main":
      return <WikiMain />;
    case "article":
      return <WikiArticle key={place.slug} slug={place.slug} />;
    case "category":
      return <WikiCategory key={place.id} id={place.id} />;
    case "portal":
      return <WikiPortal key={place.kind} kind={place.kind} />;
    case "all":
      return <WikiAll />;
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
    case "random":
      return <Random wiki={wiki} />;
    default:
      return <Nowhere />;
  }
}

/** A wiki page before its index is read, or when it cannot be: the title,
 * the bar and the page's shape in `children`. */
export function WikiWaiting({
  route,
  badge,
  actions,
  children,
}: {
  route: KnowledgeRoute;
  badge?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const place = wikiPlace(route);
  const isArticle = isWikiArticle(place);
  return (
    <div className="wiki" data-page={place.page}>
      <WorkspacePage
        title={isArticle ? "Article" : wikiPlaceTitle(place)}
        titleContent={isArticle ? <LoadingTitle label="Article" /> : undefined}
        meta={<LoadingMeta />}
        badge={badge}
        actions={actions}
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
  actions,
  failureTitle,
  fallback,
}: {
  reader: WikiReader;
  route: KnowledgeRoute;
  navigate: DataNavigate;
  badge?: ReactNode;
  actions?: ReactNode;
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
    return {
      index,
      bySlug,
      reader,
      navigate,
      revealed,
      shows,
      articles: index.articles.filter(({ tier }) => shows(tier)),
      events: index.events.filter(
        ({ tier, slug }) => shows(tier) && open(slug),
      ),
      facts: index.facts.filter(({ tier, slug }) => shows(tier) && open(slug)),
      pendingAnchor,
    };
  }, [index, reader, navigate, revealed, shows]);
  const place = wikiPlace(route);
  const replaced = error && fallback?.(error.cause);
  if (replaced) return replaced;
  if (!wiki)
    return (
      <WikiWaiting route={route} badge={badge} actions={actions}>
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
        count={head.count}
        countNoun={head.noun}
        meta={head.meta}
        badge={badge}
        actions={actions}
      >
        <WikiContext.Provider value={wiki}>
          <WikiHeadContext.Provider value={setHead}>
            <div className="wiki-bar">
              <WikiSearchBox />
              <WikiNav page={place.page} />
            </div>
            <Place place={place} wiki={wiki} />
          </WikiHeadContext.Provider>
        </WikiContext.Provider>
      </WorkspacePage>
    </div>
  );
}
