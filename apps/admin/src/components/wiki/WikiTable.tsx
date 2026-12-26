import React, { useMemo, type ReactNode } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react";
import {
  WIKI_KINDS,
  type WikiIndex,
  type WikiSummary,
} from "../../lib/private-reader-wiki";
import { easternDay, linkCounts } from "../../lib/wiki-front";
import { wikiHref } from "../../lib/wiki-routes";
import {
  CELL_WIDTHS,
  DataTable,
  Figure,
  RelativeTime,
  RowTitle,
  type Column,
  type DataTableProps,
} from "../workspace/Workspace";
import { useWiki } from "./context";
import { WIKI_KIND_ICONS } from "./kinds";

/** An article as a row's lead cell: its kind's icon, its title, and a lock
 * when it is private. */
export function ArticleTitle({ article }: { article: WikiSummary }) {
  return (
    <RowTitle
      icon={WIKI_KIND_ICONS[article.kind]}
      kind={WIKI_KINDS[article.kind].one}
      title={article.title}
      tooltip={article.title}
      href={wikiHref(article.slug)}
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
  key: "title" | "links" | "words" | "updated";
  direction: "asc" | "desc";
};

/** Articles as the rows every other list in admin has. */
export function ArticleTable({
  articles,
  label,
  sort,
  onSortChange,
  brief = false,
  ...table
}: {
  articles: readonly WikiSummary[];
  label: string;
  sort?: ArticleSort;
  onSortChange?: (sort: ArticleSort) => void;
  /** Leaves out length and age, for a short list. */
  brief?: boolean;
} & Pick<DataTableProps<WikiSummary>, "groupBy" | "groupLabel">) {
  const wiki = useWiki();
  const links = useMemo(() => linkCounts(wiki.articles), [wiki.articles]);
  const sortable = Boolean(onSortChange);
  const columns: Column<WikiSummary>[] = [
    {
      key: "title",
      header: "Article",
      sortable,
      render: (article) => <ArticleTitle article={article} />,
    },
    {
      key: "about",
      header: "About",
      share: 0.6,
      compact: "detail",
      compactLabel: false,
      render: ({ description }) => (
        <LineCell title={description}>{description}</LineCell>
      ),
    },
    {
      key: "links",
      header: "Links",
      sortable,
      width: CELL_WIDTHS.figure,
      numeric: true,
      compact: "trailing",
      compactLabel: false,
      render: ({ slug }) => <Figure value={links.get(slug) ?? 0} />,
    },
  ];
  if (!brief)
    columns.push(
      {
        key: "words",
        header: "Words",
        sortable,
        width: CELL_WIDTHS.figure,
        numeric: true,
        hideBelow: "large",
        render: ({ words }) => <Figure value={words} />,
      },
      {
        key: "updated",
        header: "Updated",
        sortable,
        width: CELL_WIDTHS.time,
        hideBelow: "large",
        render: ({ updatedAt }) => (
          <RelativeTime value={updatedAt} format="date" />
        ),
      },
    );
  return (
    <DataTable
      {...table}
      tableId={`wiki-${label}`}
      label={label}
      noun={["article", "articles"]}
      rows={[...articles]}
      rowKey="slug"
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
      collapsibleGroups={false}
      columns={[
        {
          key: "article",
          header: "Article",
          render: ({ slug }) => <ArticleTitle article={bySlug.get(slug)!} />,
        },
        {
          key: "change",
          header: "Change",
          share: 0.6,
          compact: "detail",
          compactLabel: false,
          render: ({ summary }) => (
            <LineCell title={summary}>{summary}</LineCell>
          ),
        },
        {
          key: "lines",
          header: "Lines",
          width: CELL_WIDTHS.time,
          numeric: true,
          compact: "trailing",
          compactLabel: false,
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
