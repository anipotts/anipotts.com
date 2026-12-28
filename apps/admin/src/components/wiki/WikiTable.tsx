import React, { useMemo, type ReactNode } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react";
import {
  WIKI_KINDS,
  type WikiIndex,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import { easternDay, eventSpans, linkCounts } from "../../lib/wiki-front";
import { wikiHref } from "../../lib/wiki-routes";
import { parseWikiInline, shortWikiDate, wikiPlain } from "../../lib/wiki-text";
import {
  CELL_WIDTHS,
  DataTable,
  Figure,
  RowTitle,
  type Column,
  type DataTableProps,
} from "../workspace/Workspace";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";

/** An article as a row's lead cell: its kind's icon, its title, and a lock
 * when it is private. */
export function ArticleTitle({
  article,
  mobile,
}: {
  article: WikiSummary;
  /** Line 2 on a phone. */
  mobile?: ReactNode;
}) {
  return (
    <RowTitle
      icon={WIKI_KIND_ICONS[article.kind]}
      kind={WIKI_KINDS[article.kind].one}
      title={article.title}
      tooltip={article.title}
      href={wikiHref(article.slug)}
      mobile={mobile}
      titleIndicator={
        article.tier === "intimate" && (
          <LockSimpleIcon
            className="wiki-link-lock"
            weight="regular"
            aria-label="Private article"
          />
        )
      }
    />
  );
}

/** The years an article's events cover: "2025" or "2019 to 2025". */
export function yearsOf(span: { from: string; to: string } | undefined) {
  if (!span) return null;
  const [from, to] = [span.from.slice(0, 4), span.to.slice(0, 4)];
  return from === to ? to : `${from} to ${to}`;
}

/** Text that keeps to one line, whole in its tooltip. */
export function LineCell({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <span className="wiki-cell-line" title={title}>
      {children}
    </span>
  );
}

export type ArticleSort = {
  key: "title" | "when" | "links" | "latest";
  direction: "asc" | "desc";
};

type Spans = ReturnType<typeof eventSpans>;
type Links = ReturnType<typeof linkCounts>;
type Latest = ReturnType<typeof useWiki>["latest"];

/** An article list's columns, for its rows and for its loading layout. */
function articleColumns({
  sortable = false,
  brief = false,
  happened = false,
  links,
  spans,
  latest,
}: {
  sortable?: boolean;
  brief?: boolean;
  happened?: boolean;
  links?: Links;
  spans?: Spans;
  latest?: Latest;
} = {}): Column<WikiSummary>[] {
  // An event can hold links and emphasis, and the whole row is a link already.
  const about = ({ slug, description }: WikiSummary) => {
    const event = happened && latest?.get(slug);
    return event ? wikiPlain(parseWikiInline(event.text)) : description;
  };
  const columns: Column<WikiSummary>[] = [
    {
      key: "title",
      header: "Article",
      sortable,
      render: (article) => (
        <ArticleTitle
          article={article}
          mobile={<LineCell>{about(article)}</LineCell>}
        />
      ),
    },
    {
      key: "about",
      header: happened ? "What happened" : "About",
      share: 0.6,
      min: 200,
      offPhone: true,
      priority: 2,
      render: (article) => (
        <LineCell title={about(article)}>{about(article)}</LineCell>
      ),
    },
    {
      key: "when",
      header: "When",
      sortable,
      width: CELL_WIDTHS.time,
      offPhone: happened,
      priority: happened ? 2 : 1,
      render: ({ slug }) => (
        <span className="wiki-cell-line">{yearsOf(spans?.get(slug))}</span>
      ),
    },
  ];
  if (!brief)
    columns.push(
      {
        key: "links",
        header: "Links",
        sortable,
        width: CELL_WIDTHS.figure,
        numeric: true,
        offPhone: true,
        hideBelow: "large",
        render: ({ slug }) => <Figure value={links?.get(slug) ?? 0} />,
      },
      {
        key: "latest",
        header: "Last event",
        sortable,
        width: CELL_WIDTHS.time,
        ...(happened ? { priority: 1 } : { hideBelow: "large" as const }),
        render: ({ slug }) => {
          const at = latest?.get(slug)?.at;
          return at ? <time dateTime={at}>{shortWikiDate(at)}</time> : null;
        },
      },
    );
  return columns;
}

/** An article list with nothing in it, while the wiki loads or is covered. */
export const ArticleTableShape = ({
  rows,
  grouped = false,
  happened = false,
}: {
  rows: number;
  grouped?: boolean;
  happened?: boolean;
}) => (
  <DataTable
    tableId="wiki-loading"
    label="Articles"
    noun={["article", "articles"]}
    rows={[]}
    rowKey="slug"
    phoneDetails
    columns={articleColumns({ happened })}
    groupBy={grouped ? ({ title }) => title : undefined}
    loading
    loadingRows={rows}
    loadingLines="phone"
  />
);

/** Articles as the rows every other list in admin has. */
export function ArticleTable({
  articles,
  label,
  sort,
  onSortChange,
  brief = false,
  happened = false,
  ...table
}: {
  articles: readonly WikiSummary[];
  label: string;
  sort?: ArticleSort;
  onSortChange?: (sort: ArticleSort) => void;
  /** Leaves out links and the last event, for a short list. */
  brief?: boolean;
  /** Says what happened last in each article in place of what it is about. */
  happened?: boolean;
} & Pick<DataTableProps<WikiSummary>, "groupBy" | "groupLabel">) {
  const wiki = useWiki();
  const links = useMemo(() => linkCounts(wiki.articles), [wiki.articles]);
  const spans = useMemo(() => eventSpans(wiki.events), [wiki.events]);
  const sortable = Boolean(onSortChange);
  const columns = articleColumns({
    sortable,
    brief,
    happened,
    links,
    spans,
    latest: wiki.latest,
  });
  return (
    <DataTable
      {...table}
      tableId={`wiki-${label}`}
      label={label}
      noun={["article", "articles"]}
      rows={[...articles]}
      rowKey="slug"
      phoneDetails
      columns={columns}
      collapsibleGroups={false}
      sort={sort}
      onSortChange={
        onSortChange && ((next) => onSortChange(next as ArticleSort))
      }
    />
  );
}

type Change = WikiIndex["recent"][number];

/** Changes to articles, grouped by the day they were made. */
export function ChangeTable({
  changes,
  label,
  dayLabel,
}: {
  /** Newest first. */
  changes: readonly Change[];
  label: string;
  dayLabel: (day: string) => string;
}) {
  const { bySlug } = useWiki();
  const rows = changes.map((change, at) => ({
    ...change,
    id: `${change.slug} ${change.at} ${at}`,
  }));
  return (
    <DataTable
      tableId={`wiki-${label}`}
      label={label}
      noun={["change", "changes"]}
      rows={rows}
      rowKey="id"
      groupBy={({ at }) => easternDay(at)}
      groupLabel={(day) => <time dateTime={day}>{dayLabel(day)}</time>}
      phoneDetails
      collapsibleGroups={false}
      columns={[
        {
          key: "article",
          header: "Article",
          render: ({ slug, summary }) => (
            <ArticleTitle
              article={bySlug.get(slug)!}
              mobile={<LineCell>{summary}</LineCell>}
            />
          ),
        },
        {
          key: "change",
          header: "Change",
          share: 0.6,
          offPhone: true,
          render: ({ summary }) => (
            <LineCell title={summary}>{summary}</LineCell>
          ),
        },
        {
          key: "lines",
          header: "Lines",
          width: CELL_WIDTHS.time,
          numeric: true,
          render: ({ added, removed }) => (
            <Delta added={added} removed={removed} />
          ),
        },
      ]}
    />
  );
}

/** Lines added and removed, as "+14 −3". */
export function Delta({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="wiki-delta">
      <span data-lines="added">
        <span className="sr-only">Added </span>+{added.toLocaleString("en-US")}
      </span>
      {removed > 0 && (
        <span data-lines="removed">
          <span className="sr-only">Removed </span>
          {"\u2212"}
          {removed.toLocaleString("en-US")}
        </span>
      )}
    </span>
  );
}

/** Links as the small chips other pages show values in. */
export function LinkChips({
  items,
  label,
}: {
  items: readonly {
    key: string;
    href: string;
    name: string;
    count?: number;
    title?: string;
    missing?: boolean;
  }[];
  label?: string;
}) {
  return (
    <ul className="wiki-chips" aria-label={label}>
      {items.map(({ key, href, name, count, title, missing }) => (
        <li key={key}>
          <a href={href} title={title} data-missing={missing || undefined}>
            {name}
            {count !== undefined && (
              <span>{count.toLocaleString("en-US")}</span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}
