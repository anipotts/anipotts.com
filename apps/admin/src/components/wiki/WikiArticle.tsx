import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@astryxdesign/core/Button";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  FilePlusIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import {
  WIKI_KINDS,
  WIKI_KIND_LIST,
  type WikiPage,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import {
  wikiCategoryHref,
  wikiHref,
  wikiPortalHref,
  wikiSpecialHref,
} from "../../lib/wiki-routes";
import { parseWikiBody, wikiSlug, type WikiSection } from "../../lib/wiki-text";
import { LoadingSkeleton, StateNotice } from "../workspace/Workspace";
import { ArticleContents, type ContentsEntry } from "./ArticleContents";
import {
  ArticleCards,
  ArticleTimeline,
  Blocks,
  Cover,
  Infobox,
  LeftOut,
  REFERENCES_ID,
  References,
  SEE_ALSO_ID,
  SectionHeading,
  Sections,
  TIMELINE_ID,
  TITLE_ID,
  citedBody,
  useCite,
} from "./ArticleParts";
import { counted, readingTime, wikiDay } from "./article-format";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { WikiLine, WikiLink } from "./WikiText";
import "./article.css";

const VIEWS = {
  article: "Article",
  history: "History",
  links: "What links here",
} as const;
type View = keyof typeof VIEWS;
const PANEL_ID = "_panel";

function Panel({ view, children }: { view: View; children: ReactNode }) {
  return (
    <div
      id={PANEL_ID}
      role="tabpanel"
      aria-label={VIEWS[view]}
      className="wiki-article-view"
    >
      {children}
    </div>
  );
}

/** The path this document loaded with. Opening it is the browser's own
 * navigation, so the first article leaves focus where the browser put it. */
let landed = typeof window === "undefined" ? null : window.location.pathname;

const RELATED = 4;

/** Articles that link to the same rare things. Everything links to the
 * subject of the wiki, so a shared link counts for less the more articles
 * have it. */
export function relatedArticles(
  articles: readonly WikiSummary[],
  slug: string,
  without: ReadonlySet<string>,
): WikiSummary[] {
  const self = articles.find((article) => article.slug === slug);
  if (!self) return [];
  const linked = new Map<string, number>();
  for (const { links } of articles)
    for (const link of links) linked.set(link, (linked.get(link) ?? 0) + 1);
  const mine = new Set(self.links);
  return articles
    .filter((article) => article !== self && !without.has(article.slug))
    .map((article) => {
      let score =
        (mine.has(article.slug) ? 0.5 : 0) +
        (article.links.includes(slug) ? 0.5 : 0);
      for (const link of article.links)
        if (mine.has(link)) score += 1 / Math.log2(1 + linked.get(link)!);
      return { article, score };
    })
    .filter(({ score }) => score >= 0.5)
    .sort(
      (a, b) =>
        b.score - a.score || a.article.title.localeCompare(b.article.title),
    )
    .slice(0, RELATED)
    .map(({ article }) => article);
}

/** Articles whose title or other names share words with a missing slug. */
export function similarArticles(
  articles: readonly WikiSummary[],
  slug: string,
): WikiSummary[] {
  const words = slug.split("-").filter((word) => word.length > 2);
  return articles
    .map((article) => {
      const names = [article.slug, ...article.aliases.map(wikiSlug)];
      const score = Math.max(
        ...names.map((name) => {
          if (name === slug) return 100;
          const parts = name.split("-");
          return words.reduce(
            (sum, word) =>
              sum +
              (parts.includes(word)
                ? 2
                : parts.some(
                      (part) =>
                        part.length > 2 &&
                        (part.startsWith(word) || word.startsWith(part)),
                    )
                  ? 1
                  : 0),
            0,
          );
        }),
      );
      return { article, score };
    })
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || a.article.title.localeCompare(b.article.title),
    )
    .slice(0, 6)
    .map(({ article }) => article);
}

/** The section to scroll to: the one named, or the covered one around it. */
function visibleAnchor(
  sections: readonly WikiSection[],
  anchor: string,
  revealed: boolean,
): string {
  const find = (list: readonly WikiSection[]): string | null => {
    for (const section of list) {
      if (section.id === anchor) return section.id;
      const inside = find(section.children);
      if (inside) return section.intimate && !revealed ? section.id : inside;
    }
    return null;
  };
  return find(sections) ?? anchor;
}

function useTitleFocus(slug: string) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (landed !== wikiHref(slug))
      title.current?.focus({ preventScroll: true });
    // Read again if the article mounts twice, as it does in development.
    const timer = setTimeout(() => {
      landed = null;
    });
    return () => clearTimeout(timer);
  }, [slug]);
  return title;
}

function Header({
  slug,
  article,
  covered,
}: {
  slug: string;
  article: WikiSummary | WikiPage | undefined;
  covered: boolean;
}) {
  const { bySlug } = useWiki();
  const title = useTitleFocus(slug);
  const Glyph = article && WIKI_KIND_ICONS[article.kind];
  const year =
    article?.kind === "era" && /^\d{4}$/.test(slug) ? Number(slug) : null;
  return (
    <header className="wiki-article-header">
      {article && Glyph && (
        <p className="wiki-article-overline">
          <a href={wikiPortalHref(article.kind)} className="wiki-article-kind">
            <Glyph weight="regular" aria-hidden="true" />
            {WIKI_KINDS[article.kind].one}
          </a>
          {article.tier === "intimate" && (
            <span className="wiki-article-kind">
              <LockSimpleIcon weight="regular" aria-hidden="true" />
              Private
            </span>
          )}
        </p>
      )}
      <h1 ref={title} id={TITLE_ID} tabIndex={-1} className="wiki-title">
        {article?.title ?? humanized(slug)}
      </h1>
      {article && !covered && (
        <>
          <p className="wiki-article-description">{article.description}</p>
          {article.aliases.length > 0 && (
            <p className="wiki-article-aliases">
              Also known as {article.aliases.join(", ")}
            </p>
          )}
          <p className="wiki-article-meta">
            <span>{readingTime(article.words)}</span>
            <span>
              Updated{" "}
              <time dateTime={article.updatedAt}>
                {wikiDay(article.updatedAt)}
              </time>
            </span>
          </p>
        </>
      )}
      {year !== null && !covered && (
        <nav aria-label="Years" className="wiki-article-years">
          {bySlug.has(String(year - 1)) && (
            <a href={wikiHref(String(year - 1))}>
              <ArrowLeftIcon weight="regular" aria-hidden="true" />
              {year - 1}
            </a>
          )}
          {bySlug.has(String(year + 1)) && (
            <a href={wikiHref(String(year + 1))}>
              {year + 1}
              <ArrowRightIcon weight="regular" aria-hidden="true" />
            </a>
          )}
        </nav>
      )}
    </header>
  );
}

const humanized = (slug: string) => {
  const words = slug.replaceAll("-", " ");
  return words[0]!.toUpperCase() + words.slice(1);
};

function History({ page }: { page: WikiPage }) {
  return (
    <>
      <p className="wiki-article-note">
        {counted(page.revisions.length, "revision")}, newest first. Numbers
        count lines.
      </p>
      <ol className="wiki-article-history">
        {page.revisions.map((revision, index) => (
          <li key={index}>
            <time dateTime={revision.at}>{wikiDay(revision.at)}</time>
            <span>{revision.summary}</span>
            <span className="wiki-article-lines">
              <span data-lines="added" aria-label={`${revision.added} added`}>
                +{revision.added}
              </span>
              <span
                data-lines="removed"
                aria-label={`${revision.removed} removed`}
              >
                −{revision.removed}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function LinksHere({ slugs }: { slugs: string[] }) {
  const { bySlug, shows } = useWiki();
  const known = slugs.flatMap((slug) => bySlug.get(slug) ?? []);
  const open = known.filter(({ tier }) => shows(tier));
  return (
    <>
      <div className="wiki-article-links">
        {WIKI_KIND_LIST.map((kind) => {
          const list = open
            .filter((article) => article.kind === kind)
            .sort((a, b) => a.title.localeCompare(b.title));
          const Glyph = WIKI_KIND_ICONS[kind];
          return list.length ? (
            <section key={kind} aria-labelledby={`_links-${kind}`}>
              <h2 id={`_links-${kind}`} className="wiki-article-group">
                <Glyph weight="regular" aria-hidden="true" />
                {WIKI_KINDS[kind].label}
                <span>{list.length}</span>
              </h2>
              <ul>
                {list.map((article) => (
                  <li key={article.slug}>
                    <WikiLink slug={article.slug}>{article.title}</WikiLink>
                    <p>{article.description}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
      </div>
      {open.length === 0 && known.length === 0 && (
        <p className="wiki-article-note">No other article links here yet.</p>
      )}
      <LeftOut count={known.length - open.length} one="private article" />
    </>
  );
}

function ArticleBody({ page }: { page: WikiPage }) {
  const { articles, bySlug, shows, revealed, pendingAnchor } = useWiki();
  const parsed = useMemo(() => parseWikiBody(page.body), [page.body]);
  const cited = useMemo(() => citedBody(parsed, revealed), [parsed, revealed]);
  const { lead, sections } = cited.body;
  const cite = useCite(page.references);
  const seeAlso = page.seeAlso.flatMap((slug) => bySlug.get(slug) ?? []);
  const also = seeAlso.filter(({ tier }) => shows(tier));
  const related = useMemo(
    () => relatedArticles(articles, page.slug, new Set(page.seeAlso)),
    [articles, page],
  );
  const contents = useMemo(() => {
    const entry = ({ id, title, intimate }: WikiSection) => ({
      id,
      title,
      locked: intimate && !revealed,
    });
    const own = (id: string, title: string) => ({
      id,
      title,
      locked: false,
      children: [],
    });
    const entries: ContentsEntry[] = parsed.sections.map((section) => ({
      ...entry(section),
      children:
        section.intimate && !revealed ? [] : section.children.map(entry),
    }));
    if (page.timeline.length) entries.push(own(TIMELINE_ID, "Timeline"));
    if (seeAlso.length) entries.push(own(SEE_ALSO_ID, "See also"));
    if (page.references.length) entries.push(own(REFERENCES_ID, "References"));
    return entries;
  }, [parsed, page, revealed, seeAlso.length]);
  useEffect(() => {
    let anchor = pendingAnchor.current;
    pendingAnchor.current = null;
    try {
      anchor ??= decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return;
    }
    if (!anchor) return;
    const found = visibleAnchor(parsed.sections, anchor, revealed);
    // The browser's own jump scrolls either pane and marks the target.
    if (document.getElementById(found)) window.location.replace(`#${found}`);
    // Only when the article first draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      {contents.length > 0 && <ArticleContents entries={contents} />}
      <Panel view="article">
        <article className="wiki-article-body" aria-labelledby={TITLE_ID}>
          {page.hatnote && (
            <p className="wiki-article-hatnote">
              <WikiLine text={page.hatnote} />
            </p>
          )}
          <div className="wiki-article-intro">
            {page.infobox.length > 0 && <Infobox page={page} />}
            <div className="wiki-article-lead">
              <Blocks blocks={lead} cite={cite} />
            </div>
          </div>
          <Sections sections={sections} cite={cite} />
          {page.timeline.length > 0 && (
            <ArticleTimeline events={page.timeline} />
          )}
          {seeAlso.length > 0 && (
            <section
              aria-labelledby={SEE_ALSO_ID}
              className="wiki-article-section"
            >
              <SectionHeading id={SEE_ALSO_ID} title="See also" />
              {also.length > 0 && <ArticleCards articles={also} />}
              <LeftOut
                count={seeAlso.length - also.length}
                one="private article"
              />
            </section>
          )}
          {page.references.length > 0 && (
            <References references={page.references} cited={cited} />
          )}
          <footer className="wiki-article-footer">
            {related.length > 0 && (
              <section aria-labelledby="_related">
                <h2 id="_related" className="wiki-article-group">
                  Related articles
                </h2>
                <ul className="wiki-article-related">
                  {related.map(({ slug, title, description }) => (
                    <li key={slug}>
                      <WikiLink slug={slug}>{title}</WikiLink>
                      <p>{description}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {page.categories.length > 0 && (
              <nav aria-label="Categories" className="wiki-article-categories">
                <h2 className="wiki-article-group">Categories</h2>
                <ul>
                  {page.categories.map((category) => (
                    <li key={category}>
                      <a href={wikiCategoryHref(category)}>{category}</a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </footer>
        </article>
      </Panel>
    </>
  );
}

function Missing({ slug }: { slug: string }) {
  const { index, articles } = useWiki();
  const similar = useMemo(
    () => similarArticles(articles, slug),
    [articles, slug],
  );
  const linking = articles
    .filter(({ links }) => links.includes(slug))
    .map((article) => article.slug);
  const wanted = index.wanted.find((entry) => entry.slug === slug)?.count ?? 0;
  return (
    <div className="wiki-article-missing">
      <div className="wiki-panel wiki-article-missing-note">
        <FilePlusIcon weight="regular" aria-hidden="true" />
        <p>
          <strong>No article yet</strong>
          <span>
            {wanted > 0
              ? `${counted(wanted, "article")} already ${wanted === 1 ? "links" : "link"} to this name.`
              : "Nothing in the wiki has this name."}
          </span>
        </p>
        <p className="wiki-article-missing-ways">
          <a className="wiki-link" href={wikiSpecialHref("search")}>
            <MagnifyingGlassIcon weight="regular" aria-hidden="true" />
            Search the wiki
          </a>
          <a className="wiki-link" href={wikiSpecialHref("all")}>
            All articles
          </a>
        </p>
      </div>
      {linking.length > 0 && (
        <section aria-labelledby="_linking" className="wiki-article-section">
          <h2 id="_linking" className="wiki-heading">
            What links here
          </h2>
          <LinksHere slugs={linking} />
        </section>
      )}
      {similar.length > 0 && (
        <section aria-labelledby="_similar" className="wiki-article-section">
          <h2 id="_similar" className="wiki-heading">
            Similar titles
          </h2>
          <ArticleCards articles={similar} />
        </section>
      )}
    </div>
  );
}

export function WikiArticle({ slug }: { slug: string }) {
  const { bySlug, reader, shows } = useWiki();
  const [page, setPage] = useState<WikiPage | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>("article");
  const summary = bySlug.get(slug);
  // The index says an article is private, so a covered one is never read.
  const hidden = summary ? !shows(summary.tier) : false;
  useEffect(() => {
    if (hidden) return;
    const abort = new AbortController();
    setFailed(false);
    reader.page(slug, abort.signal).then(
      (found) => !abort.signal.aborted && setPage(found),
      () => !abort.signal.aborted && setFailed(true),
    );
    return () => abort.abort();
  }, [reader, slug, attempt, hidden]);
  const article = page ?? summary;
  const covered = hidden || (page ? !shows(page.tier) : false);
  const links = page?.backlinks.length ?? 0;
  return (
    <div className="wiki-article" data-missing={page === null || undefined}>
      <Header slug={slug} article={article} covered={covered} />
      {covered ? (
        <Cover what="article" focus={TITLE_ID} />
      ) : failed ? (
        <StateNotice
          kind="error"
          title="Could not load this article"
          action={
            <Button
              label="Try again"
              size="sm"
              variant="secondary"
              icon={<ArrowClockwiseIcon weight="regular" aria-hidden="true" />}
              onClick={() => setAttempt((n) => n + 1)}
            />
          }
        />
      ) : page === undefined ? (
        <div className="wiki-article-loading">
          <LoadingSkeleton label="article" rows={6} columns={1} />
        </div>
      ) : page === null ? (
        <Missing slug={slug} />
      ) : (
        <>
          <div className="wiki-article-tabs">
            <TabList
              role="tablist"
              aria-label="Article views"
              size="sm"
              value={view}
              onChange={(value) => setView(value as View)}
            >
              <Tab value="article" label={VIEWS.article} panelId={PANEL_ID} />
              <Tab
                value="history"
                label={VIEWS.history}
                panelId={PANEL_ID}
                endContent={
                  <span className="wiki-article-count">
                    {page.revisions.length}
                  </span>
                }
              />
              <Tab
                value="links"
                label={VIEWS.links}
                panelId={PANEL_ID}
                endContent={<span className="wiki-article-count">{links}</span>}
              />
            </TabList>
          </div>
          {view === "article" ? (
            <ArticleBody page={page} />
          ) : (
            <Panel view={view}>
              {view === "history" ? (
                <History page={page} />
              ) : (
                <LinksHere slugs={page.backlinks} />
              )}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
