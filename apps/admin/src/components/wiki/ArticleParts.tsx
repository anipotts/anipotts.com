import React, { memo, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "@astryxdesign/core/Button";
import { EyeIcon, LinkSimpleIcon, LockSimpleIcon } from "@phosphor-icons/react";
import { dataRecordHref } from "../../lib/data-routes";
import {
  WIKI_KINDS,
  type WikiPage,
  type WikiReference,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import {
  wikiDate,
  type WikiBlock,
  type WikiBody,
  type WikiInline,
  type WikiListItem,
  type WikiSection,
} from "../../lib/wiki-text";
import { counted } from "./article-format";
import { useArticlePopover } from "./ArticlePopover";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";
import { WikiLine, WikiLink, WikiNodes } from "./WikiText";

/** Anchors the page itself adds. A heading's slug never has an underscore, so
 * neither can take the other's place. */
export const TITLE_ID = "_title";
export const TIMELINE_ID = "_timeline";
export const SEE_ALSO_ID = "_see-also";
export const REFERENCES_ID = "_references";
const noteId = (id: string) => `_note-${id}`;
const useIdOf = (id: string, use: number) => `_use-${id}-${use}`;

/** Where covered text would be. Showing it hands focus to the heading, since
 * the button goes away. */
export function Cover({
  what,
  focus,
}: {
  what: "article" | "section";
  focus: string;
}) {
  const { setRevealed } = useWiki();
  return (
    <div className="wiki-article-cover">
      <LockSimpleIcon weight="regular" aria-hidden="true" />
      <p>
        <strong>Private {what}</strong>
        <span>Covered until you show it. It is covered again on reload.</span>
      </p>
      <ShowPrivate
        onShow={() => {
          flushSync(() => setRevealed(true));
          document.getElementById(focus)?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}

function ShowPrivate({ onShow }: { onShow: () => void }) {
  return (
    <Button
      label="Show private"
      size="sm"
      variant="secondary"
      icon={<EyeIcon weight="regular" aria-hidden="true" />}
      onClick={onShow}
    />
  );
}

/** How many rows a list leaves out while private text is covered. */
export function LeftOut({
  count,
  one,
  many,
}: {
  count: number;
  one: string;
  many?: string;
}) {
  return count > 0 ? (
    <p className="wiki-article-left-out">
      <LockSimpleIcon weight="regular" aria-hidden="true" />
      {counted(count, one, many)} left out
    </p>
  ) : null;
}

/** Each citation in a body, numbered by use so a reference can link back to
 * it. Text under a cover is not walked: a source cited only there is private
 * too. */
export function citedBody(body: WikiBody, revealed: boolean) {
  const uses = new Map<string, number>();
  const covered = new Set<string>();
  const inline = (nodes: WikiInline[], hidden: boolean): WikiInline[] =>
    nodes.map((node) => {
      if (node.type === "cite") {
        if (hidden) {
          covered.add(node.id);
          return node;
        }
        const use = (uses.get(node.id) ?? 0) + 1;
        uses.set(node.id, use);
        return { type: "cite", id: `${node.id}:${use}` };
      }
      return "children" in node
        ? { ...node, children: inline(node.children, hidden) }
        : node;
    });
  const items = (list: WikiListItem[], hidden: boolean): WikiListItem[] =>
    list.map((item) => ({
      content: inline(item.content, hidden),
      children: items(item.children, hidden),
    }));
  const block = (hidden: boolean) => (entry: WikiBlock) => {
    switch (entry.type) {
      case "paragraph":
        return { ...entry, content: inline(entry.content, hidden) };
      case "list":
        return { ...entry, items: items(entry.items, hidden) };
      case "quote":
        return {
          ...entry,
          paragraphs: entry.paragraphs.map((nodes) => inline(nodes, hidden)),
        };
      case "table":
        return {
          ...entry,
          head: entry.head.map((nodes) => inline(nodes, hidden)),
          rows: entry.rows.map((row) =>
            row.map((nodes) => inline(nodes, hidden)),
          ),
        };
      default:
        return entry;
    }
  };
  const section = (entry: WikiSection): WikiSection => {
    const hidden = entry.intimate && !revealed;
    return {
      ...entry,
      blocks: entry.blocks.map(block(hidden)),
      children: entry.children.map(section),
    };
  };
  const lead = body.lead.map(block(false));
  const sections = body.sections.map(section);
  for (const id of uses.keys()) covered.delete(id);
  return { body: { lead, sections }, uses, covered };
}
export type Cited = ReturnType<typeof citedBody>;

function SourcePlace({ source }: { source: WikiReference }) {
  const { host, path } = source;
  const web = path && /^https?:\/\//.test(path) ? path : null;
  if (!host && !path) return null;
  const name = host?.replaceAll("-", " ");
  return (
    <span className="wiki-article-source-place">
      {name && host !== "web" && (
        <span>{name[0]!.toUpperCase() + name.slice(1)}</span>
      )}
      {web ? (
        <a href={web} className="wiki-link" target="_blank" rel="noreferrer">
          {web.replace(/^https?:\/\/(?:www\.)?|\/$/g, "")}
        </a>
      ) : (
        path && <code>{path}</code>
      )}
    </span>
  );
}

function Source({ source }: { source: WikiReference }) {
  return (
    <>
      <span className="wiki-article-source-title">
        {source.recordId ? (
          <a href={dataRecordHref(source.recordId)} className="wiki-link">
            {source.title}
          </a>
        ) : (
          source.title
        )}
      </span>
      {source.at && (
        <time className="wiki-article-source-date" dateTime={source.at}>
          {wikiDate(source.at)}
        </time>
      )}
      <SourcePlace source={source} />
      {source.note && (
        <span className="wiki-article-source-note">{source.note}</span>
      )}
    </>
  );
}

function Citation({
  source,
  number,
  use,
}: {
  source: WikiReference;
  number: number;
  use: string;
}) {
  const popover = useArticlePopover("note");
  const touch = useRef(false);
  return (
    <>
      <sup className="wiki-article-cite" id={useIdOf(source.id, Number(use))}>
        <a
          href={`#${noteId(source.id)}`}
          aria-label={`Reference ${number}`}
          {...popover.trigger}
          onPointerDown={(event) => {
            touch.current = event.pointerType === "touch";
          }}
          onClick={(event) => {
            if (!touch.current) return popover.close();
            event.preventDefault();
            popover.toggle(event.currentTarget);
          }}
        >
          [{number}]
        </a>
      </sup>
      {popover.card(() => (
        <div className="wiki-article-source">
          <Source source={source} />
        </div>
      ))}
    </>
  );
}

type Cite = (id: string) => ReactNode;

/** Draws the citations of a body from `citedBody`. */
export function useCite(references: readonly WikiReference[]): Cite {
  return useMemo(() => {
    const known = new Map(
      references.map((source, index) => [source.id, { source, index }]),
    );
    return function cite(key) {
      const [id, use] = key.split(":");
      const found = known.get(id!);
      return found && use ? (
        <Citation source={found.source} number={found.index + 1} use={use} />
      ) : null;
    };
  }, [references]);
}

function Items({
  items,
  ordered = false,
  start,
  cite,
}: {
  items: WikiListItem[];
  ordered?: boolean;
  start?: number;
  cite: Cite;
}) {
  const List = ordered ? "ol" : "ul";
  return (
    <List start={ordered && start !== 1 ? start : undefined}>
      {items.map((item, index) => (
        <li key={index}>
          <WikiNodes nodes={item.content} cite={cite} />
          {item.children.length > 0 && (
            <Items items={item.children} cite={cite} />
          )}
        </li>
      ))}
    </List>
  );
}

export function Blocks({ blocks, cite }: { blocks: WikiBlock[]; cite: Cite }) {
  return blocks.map((block, index) => {
    switch (block.type) {
      case "paragraph":
        return (
          <p key={index}>
            <WikiNodes nodes={block.content} cite={cite} />
          </p>
        );
      case "list":
        return <Items key={index} {...block} cite={cite} />;
      case "quote":
        return (
          <blockquote key={index}>
            {block.paragraphs.map((nodes, at) => (
              <p key={at}>
                <WikiNodes nodes={nodes} cite={cite} />
              </p>
            ))}
          </blockquote>
        );
      case "table":
        return (
          <div
            key={index}
            className="wiki-article-table"
            role="region"
            aria-label="Table"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {block.head.map((nodes, at) => (
                    <th key={at} scope="col">
                      <WikiNodes nodes={nodes} cite={cite} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, line) => (
                  <tr key={line}>
                    {row.map((nodes, at) => (
                      <td key={at}>
                        <WikiNodes nodes={nodes} cite={cite} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      default:
        return (
          <pre key={index} tabIndex={0} aria-label="Code">
            <code>{block.text}</code>
          </pre>
        );
    }
  });
}

/** A heading with the link to itself that appears beside it. */
export function SectionHeading({
  id,
  level = 2,
  title,
  locked = false,
  children = title,
}: {
  id: string;
  level?: number;
  title: string;
  locked?: boolean;
  children?: ReactNode;
}) {
  const Tag = `h${Math.min(level, 6)}` as "h2";
  return (
    <Tag
      id={id}
      tabIndex={-1}
      className={`wiki-article-heading${level === 2 ? " wiki-heading" : ""}`}
    >
      <span>{children}</span>
      {locked && (
        <LockSimpleIcon
          className="wiki-article-heading-lock"
          weight="regular"
          aria-label="Private section"
        />
      )}
      <a
        className="wiki-article-anchor"
        href={`#${id}`}
        title="Link to this section"
        aria-label={`Link to ${title}`}
      >
        <LinkSimpleIcon weight="regular" aria-hidden="true" />
      </a>
    </Tag>
  );
}

function Section({ section, cite }: { section: WikiSection; cite: Cite }) {
  const { revealed } = useWiki();
  const covered = section.intimate && !revealed;
  return (
    <section aria-labelledby={section.id} className="wiki-article-section">
      <SectionHeading
        id={section.id}
        level={section.level}
        title={section.title}
        locked={section.intimate}
      >
        <WikiNodes nodes={section.heading} />
      </SectionHeading>
      {covered ? (
        <Cover what="section" focus={section.id} />
      ) : (
        <>
          <Blocks blocks={section.blocks} cite={cite} />
          {section.children.map((child) => (
            <Section key={child.id} section={child} cite={cite} />
          ))}
        </>
      )}
    </section>
  );
}

export const Sections = memo(function Sections({
  sections,
  cite,
}: {
  sections: WikiSection[];
  cite: Cite;
}) {
  return sections.map((section) => (
    <Section key={section.id} section={section} cite={cite} />
  ));
});

export function Infobox({ page }: { page: WikiPage }) {
  const Glyph = WIKI_KIND_ICONS[page.kind];
  return (
    <aside className="wiki-article-infobox" aria-label="Quick facts">
      <div className="wiki-article-infobox-head">
        <span className="wiki-article-infobox-glyph">
          <Glyph weight="regular" aria-hidden="true" />
        </span>
        <p className="wiki-article-infobox-title">{page.title}</p>
        <p className="wiki-article-infobox-kind">{WIKI_KINDS[page.kind].one}</p>
      </div>
      {page.infobox.map((group, index) => (
        <div key={index} className="wiki-article-infobox-group">
          {group.heading && <h2>{group.heading}</h2>}
          <dl>
            {group.rows.map((row, at) => (
              <div key={at}>
                <dt>{row.label}</dt>
                <dd>
                  <WikiLine text={row.value} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </aside>
  );
}

const TIMELINE_FIRST = 40;

/** An article's dated events, under the year they fell in. */
export function ArticleTimeline({ events }: { events: WikiPage["timeline"] }) {
  const { shows } = useWiki();
  const [all, setAll] = useState(false);
  const open = events.filter(({ tier }) => shows(tier));
  const years = new Map<string, WikiPage["timeline"]>();
  for (const event of all ? open : open.slice(0, TIMELINE_FIRST)) {
    const year = event.at.slice(0, 4);
    if (!years.has(year)) years.set(year, []);
    years.get(year)!.push(event);
  }
  return (
    <section aria-labelledby={TIMELINE_ID} className="wiki-article-section">
      <SectionHeading id={TIMELINE_ID} title="Timeline" />
      <ol className="wiki-article-timeline">
        {[...years].map(([year, list]) => (
          <li key={year}>
            <p className="wiki-article-year">{year}</p>
            <ul>
              {list.map((event, index) => (
                <li key={index}>
                  {event.at.length > 4 && (
                    <time dateTime={event.at}>
                      {wikiDate(event.at).replace(/,? \d{4}$/, "")}
                    </time>
                  )}
                  <span>
                    <WikiLine text={event.text} />
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {!all && open.length > TIMELINE_FIRST && (
        <div>
          <Button
            label={`Show all ${open.length} events`}
            size="sm"
            variant="secondary"
            onClick={() => setAll(true)}
          />
        </div>
      )}
      <LeftOut count={events.length - open.length} one="private event" />
    </section>
  );
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
/** a to z, then aa, ab and so on. */
const letter = (index: number): string =>
  (index >= 26 ? letter(Math.floor(index / 26) - 1) : "") +
  LETTERS[index % 26]!;

export function References({
  references,
  cited,
}: {
  references: readonly WikiReference[];
  cited: Cited;
}) {
  return (
    <section aria-labelledby={REFERENCES_ID} className="wiki-article-section">
      <SectionHeading id={REFERENCES_ID} title="References" />
      <ol className="wiki-article-references">
        {references.map((source, index) => {
          if (cited.covered.has(source.id))
            return (
              <li key={source.id} className="wiki-article-reference-private">
                <span className="wiki-article-reference-number">
                  {index + 1}
                </span>
                <span>Private source</span>
              </li>
            );
          const uses = cited.uses.get(source.id) ?? 0;
          return (
            <li key={source.id} id={noteId(source.id)}>
              <span className="wiki-article-reference-number">{index + 1}</span>
              <div className="wiki-article-source">
                <Source source={source} />
                {uses > 0 && (
                  <span className="wiki-article-uses">
                    <span>Cited at</span>
                    {Array.from({ length: uses }, (_, at) => (
                      <a
                        key={at}
                        className="wiki-link"
                        href={`#${useIdOf(source.id, at + 1)}`}
                        aria-label={`Back to use ${at + 1} of reference ${index + 1}`}
                      >
                        {letter(at)}
                      </a>
                    ))}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Articles as cards. The title is the link and covers its card. */
export function ArticleCards({
  articles,
}: {
  articles: readonly WikiSummary[];
}) {
  return (
    <ul className="wiki-article-cards">
      {articles.map((article) => {
        const Glyph = WIKI_KIND_ICONS[article.kind];
        return (
          <li key={article.slug}>
            <span className="wiki-article-kind">
              <Glyph weight="regular" aria-hidden="true" />
              {WIKI_KINDS[article.kind].one}
            </span>
            <WikiLink slug={article.slug} preview={false}>
              {article.title}
            </WikiLink>
            <p>{article.description}</p>
          </li>
        );
      })}
    </ul>
  );
}
