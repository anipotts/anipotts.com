/** The one admin table: its columns, widths and loading rows. */
import React, { type ReactNode } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { OpenAIDataTable } from "./OpenAIDataTable";

/** A column's renderer and sizing. What fits is decided once, in CSS the
 * server writes (table-layout.ts). */
export type Column<T> = {
  key: string;
  header: ReactNode;
  /** Controlled sorting is implemented by the caller. */
  sortable?: boolean;
  /** Pixels (a CELL_WIDTHS width for a standard cell), or omitted to share
   * the remaining width. */
  width?: number;
  /** A flexible column's part (0 to 1) of the width the fixed columns
   * leave, so the lead keeps the rest: a detail column at 0.4 gives way
   * before the names beside it. Without it flexible columns split evenly. */
  share?: number;
  /** With `share`: the least the column takes. */
  min?: number;
  align?: "start" | "end";
  /** Figures: right-aligned, header included, in tabular numerals. */
  numeric?: boolean;
  /** Hidden in every range narrower than this one. */
  hideBelow?: "large" | "wide";
  /** The highest number gives way first where the table is too narrow. */
  priority?: number;
  render: (row: T) => ReactNode;
};

/** The fixed widths of the standard cells, cell inset included, so the same
 * kind of column lines up in every table and section. */
export const CELL_WIDTHS = {
  /** StateCell: the widest chip ("Superseded") with a record's tier glyph
   * beside it, so record, content and alert state columns line up. */
  state: 144,
  /** RelativeTime and DueTime, "Not recorded" included (85px at 14px),
   * whole even as the last column, whose end inset is 16px, not 12px. */
  time: 116,
  /** Figure and Duration. */
  figure: 80,
  /** A lone 24px tile, such as a device. */
  tile: 56,
} as const;

export type DataTableProps<T extends Record<string, unknown>> = {
  /** Stable across routes and renders. Defaults to the accessible label. */
  tableId?: string;
  renderExpanded?: (row: T) => ReactNode;
  /** Counts are caller-owned; omission never implies all records loaded. */
  groupCounts?: Readonly<Record<string, number>>;
  groupTotals?: Readonly<Record<string, number>>;
  loading?: boolean;
  /** Placeholder rows use the same table cells and responsive layout. */
  loadingRows?: number;
  error?: ReactNode;
  onRetry?: () => void;
  emptyMessage?: ReactNode;
  searchActive?: boolean;
  rows: T[];
  columns: Column<T>[];
  rowKey: keyof T & string;
  label: string;
  /** Singular and plural for the count strip. */
  noun: [string, string];
  /** On a phone each row keeps its second line (RowTitle's `mobile` and
   * `secondary`), for a table whose columns give way there. */
  phoneDetails?: boolean;
  /** Rows open something: the whole row takes the hover and the tap.
   * Read-only tables (Activity) keep rows still. */
  interactive?: boolean;
  /** One heading row per group key, in the order each group's first row
   * arrives, so one table (one header, one tab stop) holds every group. */
  groupBy?: (row: T) => string;
  groupLabel?: (key: string) => ReactNode;
  /** Use static group headings when groups should never persist in the browser. */
  collapsibleGroups?: boolean;
  /** The group that sits after the others and starts folded; its heading
   * shows its row count and opens it. Needs `groupBy`. */
  foldGroup?: string;
  /** What the folded heading counts when its rows are not the things it
   * holds (a family row folds several sources); its row count otherwise. */
  foldCount?: number;
  sort?: { key: string; direction: "asc" | "desc" };
  onSortChange?: (sort: { key: string; direction: "asc" | "desc" }) => void;
  selectedKeys?: ReadonlySet<string>;
  onSelectionChange?: (keys: Set<string>) => void;
  /** Rows are already paged by the caller. Page indexes start at zero. */
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
  };
};
export function DataTable<T extends Record<string, unknown>>(
  props: DataTableProps<T>,
) {
  return <OpenAIDataTable {...props} />;
}

/** Loading rows shaped like the rows that replace them, tile and all. Only
 * the status is spoken; Astryx Skeleton honours reduced motion. */
export function LoadingSkeleton<T extends Record<string, unknown>>({
  label,
  rows = 6,
  columns = 3,
}: {
  label: string;
  rows?: number;
  columns?: number | Column<T>[];
}) {
  if (Array.isArray(columns))
    return (
      <DataTable
        rows={[]}
        columns={columns}
        rowKey={"id" as keyof T & string}
        label={label}
        noun={["record", "records"]}
        loading
        loadingRows={rows}
      />
    );
  return (
    <VStack
      gap={0}
      role="status"
      aria-label={`Loading ${label}`}
      className="workspace-skeleton"
    >
      <Text className="sr-only">Loading {label}</Text>
      <VStack gap={0} aria-hidden="true">
        {Array.from({ length: rows }, (_, row) => (
          <HStack
            key={row}
            gap={4}
            className="workspace-skeleton-row"
            vAlign="center"
          >
            <HStack gap={3} vAlign="center" className="workspace-skeleton-lead">
              <Skeleton
                width="var(--row-mark-size)"
                height="var(--row-mark-size)"
                radius={1}
                index={row}
              />
              <Skeleton
                width={`${60 - (row % 3) * 12}%`}
                height="var(--spacing-4)"
                index={row}
              />
            </HStack>
            {Array.from({ length: columns - 1 }, (_, index) => (
              <Skeleton
                key={index}
                width="12%"
                height="var(--spacing-4)"
                index={row}
                className="workspace-skeleton-cell"
              />
            ))}
          </HStack>
        ))}
      </VStack>
    </VStack>
  );
}
