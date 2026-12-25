import React, { type ReactNode } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { wikiHref } from "../../lib/wiki-routes";
import { parseWikiInline, type WikiInline } from "../../lib/wiki-text";
import { useWiki } from "./context";
import { ArticlePreview } from "./ArticlePreview";

/** A link to an article: a preview on hover or focus, a lock on a private
 * article, and the red link for one nobody has written. */
export function WikiLink({
  slug,
  anchor = null,
  preview = true,
  children,
}: {
  slug: string;
  anchor?: string | null;
  preview?: boolean;
  children: ReactNode;
}) {
  const { bySlug, navigate, pendingAnchor } = useWiki();
  const article = bySlug.get(slug);
  const link = (
    <a
      className={article ? "wiki-link" : "wiki-link wiki-link-missing"}
      href={`${wikiHref(slug)}${anchor ? `#${anchor}` : ""}`}
      title={article ? undefined : "No article yet"}
      onClick={(event) => {
        // The shell leaves fragments to the browser, which would load a new
        // document for another article's section and lose the session.
        if (
          !anchor ||
          window.location.pathname === wikiHref(slug) ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        pendingAnchor.current = anchor;
        navigate(wikiHref(slug));
      }}
    >
      {children}
      {article?.tier === "intimate" && (
        <LockSimpleIcon
          className="wiki-link-lock"
          weight="regular"
          aria-label="Private article"
        />
      )}
    </a>
  );
  return article && preview ? (
    <ArticlePreview article={article}>{link}</ArticlePreview>
  ) : (
    link
  );
}

/** Parsed prose as elements. `cite` draws a citation; without it, citations
 * are left out. */
export function WikiNodes({
  nodes,
  cite,
  preview,
}: {
  nodes: readonly WikiInline[];
  cite?: (id: string) => ReactNode;
  preview?: boolean;
}) {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return <React.Fragment key={index}>{node.text}</React.Fragment>;
      case "code":
        return <code key={index}>{node.text}</code>;
      case "cite":
        return (
          <React.Fragment key={index}>{cite?.(node.id) ?? null}</React.Fragment>
        );
      case "wiki":
        return (
          <WikiLink
            key={index}
            slug={node.slug}
            anchor={node.anchor}
            preview={preview}
          >
            {node.label}
          </WikiLink>
        );
      case "link":
        return (
          <a
            key={index}
            className="wiki-link"
            href={node.href}
            target="_blank"
            rel="noreferrer"
          >
            <WikiNodes nodes={node.children} cite={cite} preview={preview} />
          </a>
        );
      default: {
        const Tag = node.type;
        return (
          <Tag key={index}>
            <WikiNodes nodes={node.children} cite={cite} preview={preview} />
          </Tag>
        );
      }
    }
  });
}

/** A line of article Markdown, such as a fact, an event or an infobox value. */
export function WikiLine({
  text,
  preview,
}: {
  text: string;
  preview?: boolean;
}) {
  return <WikiNodes nodes={parseWikiInline(text)} preview={preview} />;
}
