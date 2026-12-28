import React, { type ReactNode } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import type { KnowledgeRoute } from "../../lib/data-routes";
import { wikiPlace } from "../../lib/wiki-routes";
import {
  CoverProvider,
  HiddenBadge,
  Withheld,
  WorkspacePage,
} from "../workspace/Workspace";
import {
  isWikiArticle,
  wikiParent,
  wikiPlaceTitle,
  WikiSearchShape,
  WikiShape,
} from "./WikiShapes";
import "./wiki.css";

/**
 * The wiki while "Hide private" is on: every page's layout, and nothing from
 * any article. It takes no reader, so nothing is read, and every article is
 * the same page: its real sections, lengths and dates would each say
 * something about it.
 */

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
  const isArticle = isWikiArticle(place);
  const title = isArticle ? "Private article, hidden" : wikiPlaceTitle(place);
  return (
    <VStack className="wiki" data-page={place.page}>
      <WorkspacePage
        title={title}
        parent={wikiParent(place)}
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
        <HStack className="wiki-bar">
          <WikiSearchShape />
          {nav}
        </HStack>
        <CoverProvider value={true}>
          <WikiShape place={place} />
        </CoverProvider>
      </WorkspacePage>
    </VStack>
  );
}
