import { libraryNames } from "../../lib/content-library-state";
import { ContentRecordMark } from "../workspace/Workspace";
import { contentDecision } from "../../lib/content-decision";
import { restoreDeleted, takeDeleted } from "../../lib/deleted-record";
import { dispatchEditorialRecordSaved } from "../../lib/editorial-inventory-events";
import { recentlyUpdated } from "../../lib/editorial-recent-records";
export { recentlyUpdated } from "../../lib/editorial-recent-records";
import { navigateAdmin } from "../../lib/editorial-navigation";
import React, { memo, useEffect, useState } from "react";
import type { CatalogRecord, CatalogGroup } from "./EditorialApp";
import { Button } from "./WritingControls";
import { IconButton } from "./WritingControls";
import {
  ArticleIcon,
  ArrowUpRightIcon,
  BriefcaseIcon,
  CloudSlashIcon,
  FileTextIcon,
  FunnelSimpleIcon,
  PlusIcon,
  SortAscendingIcon,
  XIcon,
  type Icon,
} from "@phosphor-icons/react";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { useToast } from "@astryxdesign/core/Toast";
import { Text } from "@astryxdesign/core/Text";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "./WritingControls";
import {
  DataTable,
  FilterBar,
  FilterMenu,
  RelativeTime,
  StickyBar,
  RowTitle,
  StateNotice,
  WorkspacePage,
  badgeFor,
  type Column,
} from "../workspace/Workspace";
import {
  LIBRARY_STATUSES,
  SORT_LABELS,
  readLibraryState,
  libraryStateUrl,
  libraryGroupForPath,
  recordLibraryHref,
  type LibrarySort,
  type LibraryState,
} from "../../lib/content-library-state";

/** A record's address segment, so a search finds it by its slug too. */
const recordSlug = (record: CatalogRecord) =>
  record.publishedSlug ??
  record.id ??
  decodeURIComponent(record.href.split("?")[0]!.split("/").pop() ?? "");

export function matchingRecords(
  records: CatalogRecord[],
  query: string,
  status: string,
): CatalogRecord[] {
  const text = query.trim().toLocaleLowerCase();
  return records.filter(
    (record) =>
      (status === "all"
        ? record.status !== "deleted"
        : status === "changes"
          ? contentDecision(record).edited
          : record.status === status) &&
      `${record.title} ${record.summary ?? ""} ${recordSlug(record)}`
        .toLocaleLowerCase()
        .includes(text),
  );
}

/** Groups follow the order records move through, drafts first, whatever the
 * sort. The sort holds inside each. */
export function byStatus(records: readonly CatalogRecord[]): CatalogRecord[] {
  const place = ({ status }: CatalogRecord) => {
    const at = (LIBRARY_STATUSES as readonly string[]).indexOf(status);
    return at < 0 ? LIBRARY_STATUSES.length : at;
  };
  return [...records].sort((a, b) => place(a) - place(b));
}

const UPDATE_LABELS: Record<string, string> = {
  cms: "Published",
  hidden: "Hidden from site",
  private: "Private draft saved",
  local: "Local edit",
  git: "Latest Git change",
};

function UpdatedCell({
  updated,
  column = false,
}: {
  updated: CatalogRecord["updated"];
  column?: boolean;
}) {
  if (!updated || !Number.isFinite(Date.parse(updated.at)))
    return column ? <RelativeTime value={null} /> : null;
  return (
    <HStack gap={2} wrap="wrap">
      <RelativeTime value={updated.at} label={UPDATE_LABELS[updated.source]} />
      {updated.source === "local" && (
        <Text type="supporting" color="secondary">
          Local edit
        </Text>
      )}
    </HStack>
  );
}

/** Library rows re-render whenever the island commits. Skipping renders when
 * the recorded time and source are unchanged keeps rows still; the shared
 * live clock still advances the relative text. */
export const Updated = memo(
  UpdatedCell,
  (previous, next) =>
    previous.column === next.column &&
    previous.updated?.at === next.updated?.at &&
    previous.updated?.source === next.updated?.source,
);

/** A status filter's one name: the chip's label, from the badge table. */
function statusLabel(value: string) {
  return value === "all"
    ? "All"
    : value === "changes"
      ? "Unpublished edits"
      : badgeFor("content", value).label;
}

/** Each library's kind: its glyph, its name, its title and what it creates. */
const LIBRARIES: Record<
  string,
  { icon: Icon; kind: string; title: string; create?: [string, string] }
> = {
  recent: { icon: FileTextIcon, kind: "Record", title: libraryNames.recent },
  website: { icon: FileTextIcon, kind: "Page", title: libraryNames.website },
  writing: {
    icon: ArticleIcon,
    kind: "Article",
    title: libraryNames.writing,
    create: ["New article", "/content/new"],
  },
  work: {
    icon: BriefcaseIcon,
    kind: "Project",
    title: libraryNames.work,
    create: ["New project", "/content/new-project"],
  },
};

/** The record's kind, as a glyph and its name. */
function recordGlyph(record: CatalogRecord): [Icon, string] {
  const library =
    record.collection === "projects" ||
    record.href.startsWith("/content/projects/")
      ? LIBRARIES.work!
      : record.collection === "writing" ||
          record.href.startsWith("/content/writing/")
        ? LIBRARIES.writing!
        : LIBRARIES.website!;
  return [library.icon, library.kind];
}

/** The private draft state could not be read: a glyph, named on hover. */
function UnavailableMark() {
  return (
    <span
      className="editorial-record-unavailable"
      role="img"
      aria-label="Draft status unavailable"
      title="Draft status unavailable"
    >
      <CloudSlashIcon weight="regular" aria-hidden="true" />
    </span>
  );
}

export function ContentLibrary({
  groups,
  selectedGroup,
  initialSearch = "",
  inventoryError = false,
  draftInventoryError = inventoryError,
  siteUrl,
  title,
}: {
  groups: CatalogGroup[];
  selectedGroup?: string;
  initialSearch?: string;
  inventoryError?: boolean;
  draftInventoryError?: boolean;
  siteUrl?: string;
  /** The page's H1. Defaults to the library's name. */
  title?: string;
}) {
  const [state, setState] = useState<LibraryState>(() =>
    readLibraryState(initialSearch, selectedGroup),
  );
  const [currentUrl, setCurrentUrl] = useState(() =>
    libraryStateUrl(
      initialSearch,
      readLibraryState(initialSearch, selectedGroup),
    ),
  );
  useEffect(() => {
    const restore = () => {
      const next = readLibraryState(
        window.location.search,
        libraryGroupForPath(window.location.pathname) ?? selectedGroup,
      );
      setState(next);
      setCurrentUrl(libraryStateUrl(window.location.search, next));
    };
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("admin:workspace-navigation", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("admin:workspace-navigation", restore);
    };
  }, [selectedGroup]);
  const toast = useToast();
  useEffect(() => {
    const deleted = takeDeleted();
    if (!deleted) return;
    const offer = (body: string) =>
      void toast({
        body,
        uniqueID: "deleted-record",
        autoHideDuration: 12_000,
        endContent: (
          <Button
            label="Undo"
            size="sm"
            clickAction={async () => {
              try {
                await restoreDeleted(deleted);
                const href = `/content/${deleted.record.kind === "work" ? "projects" : "writing"}/${encodeURIComponent(deleted.record.id)}`;
                const row = groups
                  .flatMap((group) => group.records)
                  .find((item) => item.href === href);
                // Other open tabs list it again too.
                if (row)
                  dispatchEditorialRecordSaved({
                    record: deleted.record,
                    title: row.title,
                    summary: row.summary ?? "",
                    revision: deleted.revision + 1,
                    updatedAt: new Date().toISOString(),
                    changesPending: true,
                  });
                navigateAdmin(href);
              } catch {
                offer("Couldn’t bring it back. Try again.");
              }
            }}
          />
        ),
      });
    offer("Deleted");
  }, []);
  const change = (patch: Partial<LibraryState>, replace = false) => {
    const next = { ...state, ...patch };
    const url = libraryStateUrl(window.location.search, next);
    setState(next);
    setCurrentUrl(url);
    if (url !== `${window.location.pathname}${window.location.search}`) {
      window.history[replace ? "replaceState" : "pushState"](
        window.history.state,
        "",
        url,
      );
      window.dispatchEvent(new Event("editorial:library-state"));
    }
  };
  const group =
    groups.find((item) => item.name === state.group) ??
    groups.find((item) => item.name === selectedGroup) ??
    groups[0];
  const library = LIBRARIES[group?.name ?? ""] ?? LIBRARIES.website!;
  const noun: [string, string] = [
    library.kind.toLowerCase(),
    `${library.kind.toLowerCase()}s`,
  ];
  const heading = title ?? library.title;
  const create = library.create;
  const actions = create && (
    <>
      {group?.name === "work" && siteUrl && (
        <Button
          label="View work"
          tooltip="View work on the public site"
          variant="ghost"
          href={new URL("/work", siteUrl).href}
          target="_blank"
          rel="noopener noreferrer"
          icon={<ArrowUpRightIcon aria-hidden="true" />}
        />
      )}
      <Button
        label={create[0]}
        tooltip={create[0]}
        variant="ghost"
        icon={<PlusIcon weight="regular" aria-hidden="true" />}
        href={
          currentUrl.includes("?")
            ? recordLibraryHref(create[1], currentUrl)
            : create[1]
        }
        className="editorial-library-create"
      />
    </>
  );
  if (!group)
    return (
      <WorkspacePage title={heading} actions={actions}>
        <StateNotice
          kind={inventoryError ? "error" : "empty"}
          icon={inventoryError ? undefined : library.icon}
          title={inventoryError ? "Records unavailable" : "No records yet"}
        />
      </WorkspacePage>
    );
  const { q: query, status } = state;
  // The bin is behind its own filter and counts nowhere else.
  const kept = group.records.filter((item) => item.status !== "deleted");
  const decisions = new Map(
    group.records.map((item) => [
      item,
      contentDecision(item, !draftInventoryError),
    ]),
  );
  // Needs attention only reorders when records differ in what they need.
  const attentionSorts =
    new Set([...decisions.values()].map((decision) => decision.priority)).size >
    1;
  const defaultSort: LibrarySort = attentionSorts ? "attention" : "updated";
  const sort: LibrarySort =
    !attentionSorts && state.sort === "attention" ? "updated" : state.sort;
  const matched = matchingRecords(group.records, query, status);
  const records =
    sort === "title"
      ? [...matched].sort(
          (a, b) =>
            a.title.localeCompare(b.title) || a.href.localeCompare(b.href),
        )
      : sort === "attention"
        ? recentlyUpdated(matched).sort(
            (a, b) => decisions.get(a)!.priority - decisions.get(b)!.priority,
          )
        : recentlyUpdated(matched);
  const present = new Set(group.records.map((item) => item.status));
  const statusOptions = [
    ...(kept.some((item) => decisions.get(item)!.edited) ? ["changes"] : []),
    ...LIBRARY_STATUSES.filter((item) => present.has(item)),
    ...[...present]
      .filter((item) => !(LIBRARY_STATUSES as readonly string[]).includes(item))
      .sort(),
  ];
  const filtered = status !== "all" || sort !== defaultSort;
  const reset = () => change({ status: "all", sort: "attention" });
  const columns: Column<CatalogRecord>[] = [
    {
      key: "title",
      priority: 0,
      header: "Title",
      render: (item) => {
        const { edited, unavailable } = decisions.get(item)!;
        const name = edited ? `${item.title}, unpublished edits` : item.title;
        return (
          <RowTitle
            icon={group.name === "writing" ? undefined : recordGlyph(item)[0]}
            mark={
              group.name === "work" ? (
                <ContentRecordMark record={item} siteUrl={siteUrl} />
              ) : undefined
            }
            kind={recordGlyph(item)[1]}
            title={item.title}
            href={recordLibraryHref(item.href, currentUrl)}
            linkLabel={name}
            tooltip={name}
            wrap={true}
            tooltipOnFocus={edited}
            titleIndicator={
              edited ? (
                <span className="editorial-pending-label">
                  Unpublished edits
                </span>
              ) : undefined
            }
            mobile={edited ? "Unpublished edits" : undefined}
            secondary={
              unavailable ? (
                <span className="editorial-record-exception">
                  <UnavailableMark />
                </span>
              ) : undefined
            }
          />
        );
      },
    },
    {
      key: "summary",
      priority: 1,
      min: 200,
      header: "Summary",
      hideBelow: "large",
      // The summary is a teaser and gives way first: the titles keep room
      // for the library's longest, so a search never moves the columns.
      share: 0.5,
      render: (item) =>
        item.summary ? (
          <Text
            type="supporting"
            color="secondary"
            className="editorial-record-summary"
          >
            {/* A teaser gives way first, but after a whole word. */}
            <span title={item.summary}>{item.summary}</span>
          </Text>
        ) : null,
    },
    {
      key: "updated",
      priority: 2,
      header: "Last activity",
      width: 120,
      render: (item) => <Updated updated={item.updated} column />,
    },
  ];
  return (
    <WorkspacePage
      title={heading}
      count={inventoryError ? undefined : kept.length}
      countNoun={noun}
      actions={actions}
    >
      <VStack gap={5} className="editorial-library">
        <StickyBar>
          <FilterBar
            search={{
              label: `Search ${library.title.toLocaleLowerCase()}`,
              value: query,
              onChange: (q) => change({ q }, true),
            }}
          >
            {statusOptions.length > 1 && (
              <FilterMenu
                label="Status"
                icon={FunnelSimpleIcon}
                value={statusLabel(status)}
                isActive={status !== "all"}
              >
                <DropdownMenuRadioGroup
                  label="Status"
                  value={status}
                  onChange={(next) => change({ status: next })}
                >
                  {["all", ...statusOptions].map((item) => (
                    <DropdownMenuRadioItem
                      key={item}
                      value={item}
                      label={statusLabel(item)}
                    />
                  ))}
                </DropdownMenuRadioGroup>
              </FilterMenu>
            )}
            <FilterMenu
              label="Sort"
              icon={SortAscendingIcon}
              value={SORT_LABELS[sort]}
              isActive={sort !== defaultSort}
            >
              <DropdownMenuRadioGroup
                label="Sort"
                value={sort}
                onChange={(next) =>
                  change({
                    sort:
                      next === "title" || next === "updated"
                        ? next
                        : "attention",
                  })
                }
              >
                {(attentionSorts
                  ? (["attention", "updated", "title"] as const)
                  : (["updated", "title"] as const)
                ).map((item) => (
                  <DropdownMenuRadioItem
                    key={item}
                    value={item}
                    label={SORT_LABELS[item]}
                  />
                ))}
              </DropdownMenuRadioGroup>
            </FilterMenu>
            {filtered && (
              <IconButton
                label="Reset filters"
                tooltip="Reset filters"
                variant="ghost"
                size="sm"
                icon={<XIcon weight="regular" aria-hidden="true" />}
                onClick={reset}
              />
            )}
          </FilterBar>
        </StickyBar>
        {records.length ? (
          <DataTable
            tableId={`content-${group.name}`}
            phoneDetails
            groupTotals={Object.fromEntries(
              [...new Set(group.records.map((record) => record.status))].map(
                (status) => [
                  status,
                  group.records.filter((record) => record.status === status)
                    .length,
                ],
              ),
            )}
            searchActive={Boolean(query || status !== "all")}
            groupBy={(row) => row.status}
            groupLabel={(key) =>
              key === "published"
                ? "Published"
                : key === "draft"
                  ? "Drafts"
                  : key === "unpublished"
                    ? "Unpublished"
                    : badgeFor("content", key).label
            }
            rows={byStatus(records)}
            columns={columns}
            rowKey="href"
            label={`${library.title} records`}
            noun={noun}
          />
        ) : (
          <StateNotice
            kind={inventoryError ? "error" : "empty"}
            icon={inventoryError ? undefined : library.icon}
            title={
              inventoryError
                ? "Records unavailable"
                : kept.length === 0 && status === "all"
                  ? "No records yet"
                  : "No matching records"
            }
            description={
              !inventoryError && kept.length > 0
                ? `0 matching of ${kept.length}`
                : undefined
            }
            action={
              !inventoryError &&
              group.records.length > 0 &&
              (query || status !== "all") && (
                <Button
                  label="Clear filters"
                  onClick={() => change({ q: "", status: "all" })}
                />
              )
            }
          />
        )}
      </VStack>
    </WorkspacePage>
  );
}
