import React, {
  cloneElement,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { WIKI_KINDS, type WikiSummary } from "../../lib/private-reader-wiki";
import { wikiDate } from "../../lib/wiki-text";
import { counted, readingTime } from "./article-format";
import { useArticlePopover } from "./ArticlePopover";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import "./article.css";

function Preview({ article }: { article: WikiSummary }) {
  const { articles, events, latest, shows } = useWiki();
  if (!shows(article.tier))
    return (
      <p className="wiki-article-card-private">
        <LockSimpleIcon weight="regular" aria-hidden="true" />
        Private article
      </p>
    );
  const Glyph = WIKI_KIND_ICONS[article.kind];
  const links = articles.filter(
    ({ slug, links }) => slug !== article.slug && links.includes(article.slug),
  ).length;
  const dates = events
    .filter(({ slug }) => slug === article.slug)
    .map(({ at }) => at)
    .sort();
  const last = latest.get(article.slug)?.at;
  return (
    <>
      <p className="wiki-article-card-kind">
        <Glyph weight="regular" aria-hidden="true" />
        {WIKI_KINDS[article.kind].one}
      </p>
      <p className="wiki-article-card-title">{article.title}</p>
      <p className="wiki-article-card-text">{article.description}</p>
      <dl className="wiki-article-card-facts">
        {dates[0] && (
          <div>
            <dt>First event</dt>
            <dd>{wikiDate(dates[0])}</dd>
          </div>
        )}
        {last && last !== dates[0] && (
          <div>
            <dt>Last event</dt>
            <dd>{wikiDate(last)}</dd>
          </div>
        )}
        <div>
          <dt>Length</dt>
          <dd>{readingTime(article.words)}</dd>
        </div>
        {links > 0 && (
          <div>
            <dt>Linked from</dt>
            <dd>{counted(links, "article")}</dd>
          </div>
        )}
      </dl>
    </>
  );
}

/** Opens a short card about an article from the link inside it. */
export function ArticlePreview({
  article,
  children,
}: {
  article: WikiSummary;
  children: ReactNode;
}) {
  const popover = useArticlePopover("tooltip");
  if (!isValidElement(children)) return children;
  const link = children as ReactElement<{
    onClick?: (event: MouseEvent<HTMLElement>) => void;
  }>;
  return (
    <>
      {cloneElement(link, {
        ...popover.trigger,
        onClick: (event: MouseEvent<HTMLElement>) => {
          popover.close();
          link.props.onClick?.(event);
        },
      })}
      {popover.card(() => (
        <Preview article={article} />
      ))}
    </>
  );
}
