/** The layout of every wiki page with nothing from any article in it: what
 * shows while the wiki loads, when it cannot be read, and while "Hide
 * private" is on. */
import React, { type ReactNode } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { VStack } from "@astryxdesign/core/VStack";
import { WIKI_KIND_LIST, WIKI_KINDS } from "../../lib/private-reader-wiki";
import type { WikiPlace } from "../../lib/wiki-routes";
import {
  LOADING_PAGE_ROWS,
  LoadingSkeleton,
  Still,
  useCovered,
  Withheld,
  WithheldText,
  WorkspaceSection,
} from "../workspace/Workspace";
import "./wiki.css";
import "./main.css";
import "./article.css";
import "./directory.css";
import "./map.css";
import "./search.css";
import "./timeline.css";

const Rows = ({
  rows = LOADING_PAGE_ROWS,
  columns = 3,
  grouped = false,
}: {
  rows?: number;
  columns?: number;
  grouped?: boolean;
}) => {
  const table = (
    <LoadingSkeleton
      label="articles"
      rows={rows}
      columns={columns}
      grouped={grouped}
    />
  );
  return useCovered() ? <Still>{table}</Still> : table;
};

/** The search field in the bar. */
export const WikiSearchShape = () => (
  <VStack className="wiki-search-slot" aria-hidden="true">
    <VStack className="wiki-covered-search" />
  </VStack>
);

/** The row of kinds above a list or the map. */
const Kinds = () => <VStack className="wiki-shape-kinds" />;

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

/** An article: its contents, quick facts and sections. `header` is the real
 * line under the title once the index has it. */
export function ArticleShape({
  header,
  tabs = false,
}: {
  header?: ReactNode;
  tabs?: boolean;
}) {
  return (
    <VStack className="wiki-article">
      {header ?? (
        <HStack className="wiki-article-header">
          <Withheld size="line" label="Details hidden" />
        </HStack>
      )}
      {tabs && (
        <VStack className="wiki-article-tabs">
          <TabList size="sm" value="article" onChange={() => {}}>
            <Tab value="article" label="Article" />
            <Tab value="history" label="History" />
            <Tab value="links" label="What links here" />
          </TabList>
        </VStack>
      )}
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
        <VStack className="wiki-article-intro">
          <aside className="wiki-article-infobox" aria-label="Quick facts">
            <WithheldText lines={12} />
          </aside>
          <VStack className="wiki-article-lead">
            <WithheldText lines={4} />
            <WithheldText lines={3} />
          </VStack>
        </VStack>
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
    </VStack>
  );
}

function Main() {
  return (
    <VStack className="wiki-main">
      <VStack className="wiki-main-opening">
        <WorkspaceSection title="Today's article">
          <VStack className="wiki-panel">
            <WithheldText lines={9} />
          </VStack>
        </WorkspaceSection>
        <WorkspaceSection title="On this day">
          <VStack className="wiki-panel">
            <WithheldText lines={9} />
          </VStack>
        </WorkspaceSection>
      </VStack>
      <WorkspaceSection title="Did you know">
        <VStack className="wiki-panel">
          <WithheldText lines={5} />
        </VStack>
      </WorkspaceSection>
      <WorkspaceSection title="Browse by kind">
        <Rows rows={WIKI_KIND_LIST.length} />
      </WorkspaceSection>
      <WorkspaceSection title="Year by year">
        <VStack className="wiki-panel wiki-shape-years" />
      </WorkspaceSection>
      <WorkspaceSection title="Most connected">
        <Rows rows={8} />
      </WorkspaceSection>
      <WorkspaceSection title="Recently changed">
        <Rows rows={8} grouped />
      </WorkspaceSection>
    </VStack>
  );
}

/** Years as bars, then each year's events beside its name. */
function Timeline() {
  return (
    <VStack className="wiki-time">
      <Kinds />
      <VStack className="wiki-time-density">
        <p className="wiki-time-now">
          <strong>
            <Withheld />
          </strong>
        </p>
        <VStack className="wiki-shape-density" />
      </VStack>
      <VStack className="wiki-time-years">
        {[4, 6, 6].map((events, year) => (
          <section key={year} className="wiki-time-year">
            <header>
              <h2>
                <Withheld />
              </h2>
            </header>
            <VStack className="wiki-time-months">
              {Array.from({ length: events }, (_, event) => (
                <WithheldText key={event} lines={2} />
              ))}
            </VStack>
          </section>
        ))}
      </VStack>
    </VStack>
  );
}

/** An article's own title, which its address does not give away in words. */
export const isWikiArticle = ({ page }: WikiPlace) =>
  page === "article" || page === "record";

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

/** A page's title, for as long as only its address is known. */
export function wikiPlaceTitle(place: WikiPlace): string {
  return place.page === "portal"
    ? WIKI_KINDS[place.kind].label
    : (TITLES[place.page] ?? "Wiki");
}

/** One page's layout under the title and the bar. */
export function WikiShape({ place }: { place: WikiPlace }) {
  const covered = useCovered();
  switch (place.page) {
    case "article":
    case "record":
      return <ArticleShape tabs={!covered} />;
    case "main":
      return <Main />;
    case "map":
      return (
        <VStack className="wiki-map">
          <Kinds />
          <VStack className="wiki-map-stage" />
        </VStack>
      );
    case "timeline":
      return <Timeline />;
    case "all":
    case "portal":
      return (
        <VStack className="wiki-dir">
          <Kinds />
          <VStack className="wiki-dir-index">
            {place.page === "all" && <VStack className="wiki-shape-letters" />}
            <Rows columns={5} grouped />
          </VStack>
        </VStack>
      );
    case "recent":
      return <Rows grouped />;
    default:
      return <Rows />;
  }
}
