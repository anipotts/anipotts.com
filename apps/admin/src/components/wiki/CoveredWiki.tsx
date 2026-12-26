import React, { type ReactNode } from "react";
import type { KnowledgeRoute } from "../../lib/data-routes";
import { WIKI_KINDS } from "../../lib/private-reader-wiki";
import { wikiPlace, type WikiPlace } from "../../lib/wiki-routes";
import {
  HiddenBadge,
  LoadingSkeleton,
  Still,
  Withheld,
  WithheldText,
  WorkspacePage,
  WorkspaceSection,
} from "../workspace/Workspace";
import "./wiki.css";
import "./main.css";
import "./article.css";

/**
 * The wiki while "Hide private" is on: every page's layout, and nothing from
 * any article. It takes no reader, so nothing is read, and every article is
 * the same page: its real sections, lengths and dates would each say
 * something about it.
 */

const Rows = ({
  rows = 8,
  columns = 3,
}: {
  rows?: number;
  columns?: number;
}) => (
  <Still>
    <LoadingSkeleton label="articles" rows={rows} columns={columns} />
  </Still>
);

function Section({ children }: { children: ReactNode }) {
  return (
    <section className="wiki-article-section">
      <h2 className="wiki-article-heading">
        <Withheld size="title" label="Section, hidden" />
      </h2>
      {children}
    </section>
  );
}

function Article() {
  return (
    <div className="wiki-article">
      <div className="wiki-article-header">
        <Withheld size="line" label="Details hidden" />
      </div>
      <nav className="wiki-article-contents" aria-label="Contents">
        <p className="wiki-article-contents-title">Contents</p>
        <ol className="wiki-covered-contents">
          {Array.from({ length: 6 }, (_, line) => (
            <li key={line}>
              <Withheld size="title" />
            </li>
          ))}
        </ol>
      </nav>
      <article
        className="wiki-article-body wiki-article-view"
        aria-label="Private article"
      >
        <div className="wiki-article-intro">
          <aside className="wiki-article-infobox" aria-label="Quick facts">
            <WithheldText lines={7} />
          </aside>
          <div className="wiki-article-lead">
            <WithheldText lines={5} />
          </div>
        </div>
        <Section>
          <WithheldText lines={4} />
          <WithheldText lines={3} />
        </Section>
        <Section>
          <WithheldText lines={5} />
        </Section>
        <Section>
          <WithheldText lines={3} />
        </Section>
      </article>
    </div>
  );
}

function Main() {
  return (
    <div className="wiki-main">
      <div className="wiki-main-opening">
        <WorkspaceSection title="Today's article">
          <div className="wiki-panel">
            <Withheld size="title" />
            <WithheldText lines={5} />
          </div>
        </WorkspaceSection>
        <WorkspaceSection title="On this day">
          <div className="wiki-panel">
            <WithheldText lines={6} />
          </div>
        </WorkspaceSection>
      </div>
      <WorkspaceSection title="Did you know">
        <div className="wiki-panel">
          <WithheldText lines={3} />
        </div>
      </WorkspaceSection>
      {["Browse by kind", "Most connected", "Recently changed"].map((title) => (
        <WorkspaceSection key={title} title={title}>
          <Rows rows={5} />
        </WorkspaceSection>
      ))}
    </div>
  );
}

const TITLES: Partial<Record<WikiPlace["page"], string>> = {
  all: "All articles",
  categories: "Categories",
  category: "Category",
  map: "Map",
  random: "Random article",
  recent: "Recent changes",
  search: "Search",
  timeline: "Timeline",
};

export function CoveredWiki({
  route,
  nav,
  badge,
}: {
  route: KnowledgeRoute;
  /** The wiki's own links, which name no article. */
  nav: ReactNode;
  badge?: ReactNode;
}) {
  const place = wikiPlace(route);
  const isArticle = place.page === "article" || place.page === "record";
  const title =
    place.page === "portal"
      ? WIKI_KINDS[place.kind].label
      : isArticle
        ? "Private article, hidden"
        : (TITLES[place.page] ?? "Wiki");
  return (
    <div className="wiki" data-page={place.page}>
      <WorkspacePage
        title={title}
        titleContent={
          isArticle ? <Withheld size="title" label={title} /> : undefined
        }
        badge={
          <>
            {badge}
            <HiddenBadge />
          </>
        }
      >
        <div className="wiki-bar">
          <div className="wiki-covered-search" aria-hidden="true" />
          {nav}
        </div>
        {isArticle ? (
          <Article />
        ) : place.page === "main" ? (
          <Main />
        ) : place.page === "map" ? (
          <div className="wiki-covered-map" aria-hidden="true" />
        ) : (
          <Rows rows={14} />
        )}
      </WorkspacePage>
    </div>
  );
}
