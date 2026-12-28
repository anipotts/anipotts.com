import React, {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { onHandedSearch, takeSearch } from "../../lib/search-handoff";
import { Button } from "@astryxdesign/core/Button";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Text } from "@astryxdesign/core/Text";
import {
  ToggleButton,
  ToggleButtonGroup,
} from "@astryxdesign/core/ToggleButton";
import { VStack } from "@astryxdesign/core/VStack";
import {
  FunnelSimpleIcon,
  MagnifyingGlassIcon,
  ShapesIcon,
  XIcon,
} from "@phosphor-icons/react";
import { nextDataOffset, type DataResult } from "../../data/personal-context";
import {
  DataReadSession,
  appendDataBody,
  type DataReader,
} from "../../lib/data-read-session";
import { useHidePrivate } from "../../lib/hide-private";
import {
  DATA_KINDS,
  dataKind,
  dataRecordHref,
  dataRecordsHref,
  type DataKind,
  type RecordsRoute,
} from "../../lib/data-routes";
import { deviceName } from "../../lib/naming";
import { effectiveDate, occurredText } from "../../lib/data-record";
import { useLiveText } from "../../lib/live-clock";
import { recordLine } from "../../lib/record-line";
import { countText, hourText } from "../workspace/format";
import { BrandTile } from "../BrandTile";
import { pageTop } from "../../lib/motion";
import { SplitView } from "../astryx/SplitView";
import {
  badgeFor,
  CELL_WIDTHS,
  DataTable,
  DayLabel,
  FilterBar,
  FilterMenu,
  InlineNotice,
  LOADING_PAGE_ROWS,
  LoadingSkeleton,
  RowTitle,
  StickyBar,
  StateBadge,
  StateNotice,
  Withheld,
  type Column,
} from "../workspace/Workspace";
import {
  parseItems,
  parseConversationRow,
  selfLast,
  coverRecord,
  foldConversations,
  parseRecord,
  recordDay,
  recordMark,
  type DataRecord,
  type RecordRow,
} from "./data-model";
import { ReadNotice, type DataNavigate } from "./DataNotices";
import { RecordPanel } from "./RecordPanel";
import { useRoutedPanel } from "./useRoutedPanel";
import {
  SourceNamesContext,
  namedSource,
  useNamedSource,
  useSourceNamesState,
} from "./source-catalog";
import { provideSearchEntries } from "../../lib/admin-search-index";
import "./data-workspace.css";

type Failure = Exclude<DataResult, { state: "ready" }>;

type Noun = readonly [one: string, many: string];
export const RECORDS: Noun = ["record", "records"];
const CONVERSATIONS: Noun = ["conversation", "conversations"];

type ListedRecord = DataRecord & Partial<Pick<RecordRow, "members" | "count">>;

/** A row's lead: the app's icon, which names the record's kind and source on
 * hover and to assistive technology, then who or what the record is. */
function RecordLead({
  record,
  ...row
}: {
  record: ListedRecord;
} & Pick<
  React.ComponentProps<typeof RowTitle>,
  "href" | "onSelect" | "isPressed" | "controls"
>) {
  const source = useNamedSource(record.source, record.host);
  const mark = recordMark(record);
  // How many messages a row holds is the conversation's to say.
  const count = record.covered
    ? 1
    : (record.count ?? record.members?.length ?? 1);
  const showState = !badgeFor("record", record.status).isDefault;
  const device = source?.device && record.host && deviceName(record.host);
  const from = source && (device ? `${source.name} on ${device}` : source.name);
  return (
    <RowTitle
      {...row}
      icon={mark.tile ? undefined : mark.glyph}
      mark={
        mark.tile ? (
          <BrandTile id={mark.tile.id} kind={mark.tile.kind} />
        ) : undefined
      }
      kind={from ? `${mark.kindName}, ${from}` : mark.kindName}
      title={mark.name}
      tooltip={mark.name}
      wrap={false}
      withheld={record.covered}
      titleIndicator={
        <>
          {count > 1 && (
            <span className="records-row-count">
              <span aria-hidden="true">{countText(count)}</span>
              <span className="sr-only">, {count} messages</span>
            </span>
          )}
          {showState && (
            <span className="records-row-state">
              <StateBadge domain="record" state={record.status} />
            </span>
          )}
        </>
      }
      mobile={<RecordWords record={record} />}
    />
  );
}

/** One line of what a record says: a message's words, a day's sites, a
 * fact's value, or the reader's excerpt in a search. */
function RecordWords({ record }: { record: DataRecord }) {
  if (record.covered) return <Withheld size="line" />;
  const { name } = recordMark(record);
  const line = record.excerpt ?? recordLine(record, name);
  return line && line !== name ? (
    <span className="records-row-line" title={line}>
      {line}
    </span>
  ) : null;
}

/**
 * When a record happened: the date the reader's list is sorted by (ledger
 * A-28). System orders records by occurred date, newest first, and those
 * with none last by observed time, so this column is that key: the occurred
 * date, relative within a day and otherwise at System's own precision
 * (lib/data-record.ts occurredText), or, for a record System holds no
 * occurred date for, its observed time, muted and labelled as observed.
 */
export function OccurredTime({ record }: { record: DataRecord }) {
  const occurred = Boolean(
    occurredText(record.occurredAt, record.datePrecision, Date.now()),
  );
  const value = occurred ? record.occurredAt : record.observedAt;
  const text = useLiveText(
    (now) =>
      (occurred
        ? occurredText(record.occurredAt, record.datePrecision, now)
        : occurredText(record.observedAt, null, now)) ?? "",
    Date.now(),
  );
  if (!text)
    return (
      <Text color="secondary" className="workspace-time">
        Not recorded
      </Text>
    );
  const full = occurred
    ? `Occurred: ${effectiveDate(record.occurredAt, record.datePrecision)}`
    : `Observed: ${effectiveDate(record.observedAt, null)}. No occurred date`;
  return (
    <time
      className="workspace-time"
      data-observed={occurred ? undefined : ""}
      dateTime={value ?? undefined}
      title={full}
      aria-label={full}
      suppressHydrationWarning
    >
      {text}
    </time>
  );
}

/** The time of day under a day heading. A record dated only to its day has
 * none, and the heading already says the rest. */
function ClockTime({ record }: { record: DataRecord }) {
  const at = Date.parse(record.occurredAt ?? "");
  // System stores such a day as midnight UTC, which is no time of day.
  const timed =
    record.datePrecision !== "day" && /T\d/.test(record.occurredAt ?? "");
  if (!timed || !Number.isFinite(at) || recordDay(record).startsWith("partial"))
    return null;
  const full = `Occurred: ${effectiveDate(record.occurredAt, record.datePrecision)}`;
  return (
    <time
      className="workspace-time"
      dateTime={record.occurredAt!}
      title={full}
      aria-label={full}
    >
      {hourText(at)}
    </time>
  );
}

/**
 * Record rows, for Records and the overview: one line each. Who or what it
 * is, one line of what it says, and its time. The app's icon stands for the
 * source. On a phone the words drop under the name.
 */
export function recordColumns({
  href,
  onSelect,
  selectedId = null,
  controls,
  byDay = false,
}: {
  href: (record: DataRecord) => string;
  onSelect?: (record: DataRecord, trigger: HTMLElement) => void;
  selectedId?: string | null;
  controls?: string;
  /** Rows sit under their day, so each shows only its time of day. */
  byDay?: boolean;
}): Column<ListedRecord>[] {
  return [
    {
      key: "record",
      priority: 0,
      header: "Record",
      render: (record) => (
        <RecordLead
          record={record}
          href={href(record)}
          onSelect={
            onSelect ? (trigger) => onSelect(record, trigger) : undefined
          }
          isPressed={
            onSelect
              ? selectedId !== null &&
                (record.members ?? [record.id]).includes(selectedId)
              : undefined
          }
          controls={controls}
        />
      ),
    },
    {
      key: "words",
      priority: 2,
      header: "What it says",
      share: 0.68,
      min: 200,
      offPhone: true,
      render: (record) => <RecordWords record={record} />,
    },
    byDay
      ? {
          key: "occurred",
          priority: 1,
          header: "Time",
          width: CELL_WIDTHS.clock,
          align: "end",
          render: (record) => <ClockTime record={record} />,
        }
      : {
          key: "occurred",
          priority: 1,
          header: "Time",
          width: CELL_WIDTHS.time,
          align: "end",
          render: (record) => <OccurredTime record={record} />,
        },
  ];
}

/** The list before it is read: its rows under their day. */
export function RecordsLoading({ byDay = true }: { byDay?: boolean }) {
  return (
    <LoadingSkeleton
      label="records"
      rows={LOADING_PAGE_ROWS}
      lines="phone"
      grouped={byDay}
      columns={recordColumns({ href: () => "", byDay })}
    />
  );
}

type KindCounts = ReadonlyMap<string, number>;

/** What the store holds per kind, most first. Null until the reader says, or
 * when an older one does not count. */
function useKindCounts(reader: DataReader, wanted: boolean): KindCounts | null {
  const [known, setKnown] = useState<{
    reader: DataReader;
    counts: KindCounts | null;
  } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    const session = new DataReadSession();
    session.run(reader, { method: "status" }).then(
      (result) => {
        if (!live || result?.state !== "ready") return;
        const kinds = result.data.kinds;
        const counts =
          kinds && typeof kinds === "object" && !Array.isArray(kinds)
            ? new Map(
                Object.entries(kinds).filter(
                  (entry): entry is [string, number] =>
                    typeof entry[1] === "number" && entry[1] > 0,
                ),
              )
            : null;
        setKnown({ reader, counts: counts?.size ? counts : null });
      },
      () => {},
    );
    return () => {
      live = false;
      session.invalidate();
    };
  }, [reader, wanted]);
  return known?.reader === reader ? known.counts : null;
}

/** The types the menu offers: those the store holds, most first. Without
 * counts, every type, messages and browsing first as those opened most. */
function kindChoices(counts: KindCounts | null, active: DataKind): DataKind[] {
  const kinds = (Object.keys(DATA_KINDS) as DataKind[]).filter(
    (kind) => kind !== "all",
  );
  if (counts)
    return kinds
      .filter((kind) => counts.has(kind) || kind === active)
      .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  const first: DataKind[] = ["message", "browsing_day"];
  return [...first, ...kinds.filter((kind) => !first.includes(kind))];
}

/** The types opened most, as buttons. The menu beside them holds every type,
 * and on a phone it is the only one. A fixed list, so nothing moves when the
 * counts arrive. */
const TYPE_BUTTONS = [
  "all",
  "message",
  "browsing_day",
  "work_day",
  "note",
  "document",
  "voice_memo",
  "health_day",
] as const satisfies readonly DataKind[];

/** The search, the source filter and how the list groups, then the types. */
export function RecordsToolbar({
  route,
  navigate,
  query = "",
  onSearch = () => {},
  onClear,
  busy = false,
  disabled = false,
  onReset,
  searchKey = 0,
  sourceCatalogComplete = true,
  counts = null,
  grouping = "day",
  onGrouping,
}: {
  route: RecordsRoute;
  navigate: DataNavigate;
  query?: string;
  onSearch?: (query: string) => void;
  onClear?: () => void;
  busy?: boolean;
  disabled?: boolean;
  onReset?: () => void;
  searchKey?: number;
  sourceCatalogComplete?: boolean;
  counts?: KindCounts | null;
  grouping?: RecordsGrouping;
  onGrouping?: (grouping: RecordsGrouping) => void;
}) {
  const filter = (next: { kind?: DataKind; source?: string | null }) => {
    const value = {
      kind: next.kind ?? route.kind,
      source: next.source === undefined ? route.source : next.source,
    };
    navigate(
      route.id ? dataRecordHref(route.id, value) : dataRecordsHref(value),
      { replace: true },
    );
  };
  const hidden = useHidePrivate();
  const source = useNamedSource(route.source);
  const sources = useContext(SourceNamesContext);
  const registeredSources = [...sources.entries()];
  const sourceOptions = registeredSources
    .map(([id, entry]) => {
      const sameName = registeredSources.filter(
        ([otherId, other]) => otherId !== id && other.name === entry.name,
      );
      const label =
        sameName.length === 0
          ? entry.name
          : entry.device &&
              sameName.every(([, other]) => other.device !== entry.device)
            ? `${entry.name} on ${deviceName(entry.device)}`
            : `${entry.name} (${id})`;
      return { id, label };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const bar = (
    <FilterBar
      key={searchKey}
      search={{
        label: hidden ? "Search is off while hidden" : "Search records",
        value: query,
        onChange: (value) => onSearch(value.slice(0, 2048)),
        onClear,
        isBusy: busy,
        isDisabled: disabled || hidden,
      }}
    >
      <HStack inert={disabled || undefined} gap={1} wrap="wrap">
        {(source || sourceOptions.length > 0 || disabled) && (
          <FilterMenu
            label="Source"
            value={
              sourceOptions.find((option) => option.id === route.source)
                ?.label ??
              source?.name ??
              (sourceCatalogComplete ? "All" : "Loaded records")
            }
            icon={FunnelSimpleIcon}
            isActive={Boolean(source)}
          >
            <DropdownMenuRadioGroup
              label="Source"
              value={route.source ?? ""}
              onChange={(value) => filter({ source: value || null })}
            >
              <DropdownMenuRadioItem value="" label="All sources" />
              {sourceOptions.map(({ id, label }) => (
                <DropdownMenuRadioItem key={id} value={id} label={label} />
              ))}
            </DropdownMenuRadioGroup>
          </FilterMenu>
        )}
        {onGrouping && (
          <ToggleButtonGroup
            label="List"
            size="sm"
            isDisabled={disabled}
            value={grouping}
            onChange={(next) => {
              if (next !== "person" && next !== "day") return;
              onGrouping(next);
              if (next === "person" && route.kind !== "message")
                filter({ kind: "message" });
            }}
          >
            <ToggleButton value="day" label="By day" />
            <ToggleButton value="person" label="By person" />
          </ToggleButtonGroup>
        )}
        {onReset && (
          <IconButton
            label="Reset filters"
            tooltip="Reset filters"
            variant="ghost"
            size="sm"
            icon={<XIcon weight="regular" aria-hidden="true" />}
            onClick={onReset}
          />
        )}
      </HStack>
    </FilterBar>
  );
  const shortcut = TYPE_BUTTONS.some((type) => type === route.kind);
  return (
    <StickyBar gap={2}>
      {bar}
      <HStack inert={disabled || undefined} gap={1} vAlign="center">
        <HStack className="records-type-buttons">
          <ToggleButtonGroup
            label="Common types"
            size="sm"
            isDisabled={disabled}
            value={shortcut ? route.kind : null}
            onChange={(next) => filter({ kind: dataKind(next as string) })}
          >
            {TYPE_BUTTONS.map((type) => (
              <ToggleButton
                key={type}
                value={type}
                label={type === "all" ? "All" : DATA_KINDS[type].label}
              />
            ))}
          </ToggleButtonGroup>
        </HStack>
        <FilterMenu
          label="Type"
          value={route.kind === "all" ? "All" : DATA_KINDS[route.kind].label}
          icon={ShapesIcon}
          isActive={!shortcut}
          showLabel
        >
          <DropdownMenuRadioGroup
            label="Type"
            value={route.kind}
            onChange={(value) => filter({ kind: dataKind(value) })}
          >
            <DropdownMenuRadioItem value="all" label="All types" />
            {kindChoices(counts, route.kind).map((kind) => (
              <DropdownMenuRadioItem
                key={kind}
                value={kind}
                label={DATA_KINDS[kind].label}
                endContent={
                  counts && (
                    <span className="workspace-count workspace-figure">
                      {countText(counts.get(kind) ?? 0)}
                    </span>
                  )
                }
              />
            ))}
          </DropdownMenuRadioGroup>
        </FilterMenu>
      </HStack>
    </StickyBar>
  );
}

/** A page of the list. A day of one chat folds to a row, so a page holds more
 * records than it shows. */
const RECORDS_PAGE = 60;
/** When most of a page folds into a few chats, the next pages are read right
 * away until the list has this many rows, or this many pages were read. */
const FILL_ROWS = 12;
const FILL_PAGES = 4;
/** By person a whole chat is one row, so a page reads the reader's most. */
const PEOPLE_PAGE = 200;
/** A page of whole conversations, from a reader that lists them. */
const CONVERSATIONS_PAGE = 60;

/** How messages are listed: a row per chat per day, or a row per chat. */
export type RecordsGrouping = "day" | "person";

/** Bound compatibility scanning when an older reader rejects source filters. */
const SOURCE_PAGE_READS = 5;
const SOURCE_PAGE_FILL = 10;

type List = {
  key: string;
  reader: DataReader;
  items: DataRecord[];
  /** The reader's own list of conversations. `items` are then its rows. */
  chats?: { rows: RecordRow[]; unplaced: number };
  /** The reader's total for the search; unknown while a source filter
   * applies and more pages remain. */
  total: number | null;
  next: number | null;
  failure: Failure | null;
};

/** The list with the next page of the reader's conversations on its end. A
 * chat whose newest message changed between two pages keeps its first row. */
function withConversations(list: List, result: DataResult): List {
  if (result.state !== "ready") return { ...list, failure: result };
  const rows = [...(list.chats?.rows ?? [])];
  const identity = (row: RecordRow) => row.conversation?.id ?? row.id;
  const seen = new Set(rows.map(identity));
  for (const row of parseItems(result.data, parseConversationRow)) {
    if (seen.has(identity(row))) continue;
    seen.add(identity(row));
    rows.push(row);
  }
  const { total, next_offset, unplaced } = result.data;
  return {
    ...list,
    items: rows,
    chats: { rows, unplaced: typeof unplaced === "number" ? unplaced : 0 },
    total: typeof total === "number" ? total : null,
    next: next_offset as number | null,
    failure: null,
  };
}

/**
 * Records: one live search with kind and source filters. An empty query
 * lists the most recent records. Opening a record moves to
 * /data/records/<id> in this document, so the private session carries over;
 * back, Escape and the back icon return to the list with focus on the row.
 * The list is read only while it is shown.
 */
export function RecordsExplorer({
  reader,
  route,
  navigate,
  split,
  onCount,
}: {
  reader: DataReader;
  route: RecordsRoute;
  navigate: DataNavigate;
  split: boolean;
  /** How many the list holds, and of what. */
  onCount?: (count: number | undefined, noun: Noun) => void;
}) {
  const { id, kind, source } = route;
  const detailId = useId();
  const hidePrivate = useHidePrivate();
  // Opened from global search, the first read is already that search. Hidden,
  // records can't be searched, so the words are dropped.
  const [search, setSearch] = useState(() => {
    const words = takeSearch("records");
    return { q: hidePrivate ? "" : words, n: 0 };
  });
  useEffect(
    () =>
      onHandedSearch("records", (q) => {
        if (!hidePrivate) setSearch(({ n }) => ({ q, n: n + 1 }));
      }),
    [hidePrivate],
  );
  const [searchKey, setSearchKey] = useState(0);
  const [grouping, setGrouping] = useState<RecordsGrouping>("day");
  // Only messages have a person, so any other type lists by day.
  const byPerson = grouping === "person" && kind === "message";
  const byDay = !byPerson && !search.q;
  const key = `${kind}|${source}|${byPerson}|${search.n}`;
  const [resultList, setList] = useState<List | null>(null);
  const list =
    resultList?.key === key && resultList.reader === reader ? resultList : null;
  const sourceCatalog = useSourceNamesState(reader);
  const listShown = !id || split;
  const counts = useKindCounts(reader, listShown);
  // A search lists each match, a day of one chat is one row, and by person
  // each chat is one row.
  const rows = useMemo<RecordRow[] | undefined>(
    () =>
      list?.chats
        ? selfLast(list.chats.rows)
        : search.q && !byPerson
          ? list?.items.map((item) => ({ ...item, members: [item.id] }))
          : list
            ? foldConversations(list.items, byPerson ? "person" : "day")
            : undefined,
    [list, search.q, byPerson],
  );
  const items = useMemo(
    () =>
      hidePrivate
        ? rows?.map((row) => ({
            ...coverRecord(row),
            members: row.members,
            count: row.count,
          }))
        : rows,
    [hidePrivate, rows],
  );
  const names = useMemo(() => {
    const choices = new Map(sourceCatalog.names);
    for (const record of items ?? []) {
      if (record.source && !choices.has(record.source)) {
        const source = namedSource(record.source, choices, record.host);
        choices.set(record.source, {
          name: source.name,
          tile: source.tile,
          device: source.device?.id ?? null,
        });
      }
    }
    return choices;
  }, [items, sourceCatalog.names]);
  // The records this session has listed are what search finds under
  // Data. They go with the list: a locked or ended session remounts it.
  useEffect(
    () =>
      items?.length && !hidePrivate
        ? provideSearchEntries(
            "data",
            items.map((item) => {
              const mark = recordMark(item);
              return {
                id: `data:record:${item.id}`,
                label: mark.name,
                domain: "data" as const,
                kind: "record",
                currentFact: mark.kindName,
                source: item.source
                  ? namedSource(item.source, names, item.host).name
                  : "",
                freshness: "current",
                href: dataRecordHref(item.id),
                // The title as the reader wrote it still finds the record.
                keywords: [mark.kindName, ...(item.title ? [item.title] : [])],
                icon: mark.glyph,
              };
            }),
          )
        : undefined,
    [items, names, hidePrivate],
  );
  const [busy, setBusy] = useState(false);
  const [record, setRecord] = useState<DataRecord | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const listSession = useRef(new DataReadSession());
  const detailSession = useRef(new DataReadSession());
  const reads = useRef(0);
  const loaded = useRef<{ key: string; reader: DataReader } | null>(null);
  const legacyReader = useRef<DataReader | null>(null);
  const unlistedReader = useRef<DataReader | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusRow = useRef<number | null>(null);
  const filter = { kind, source };
  const { panel, select, close } = useRoutedPanel({
    id,
    itemHref: (item) => dataRecordHref(item, filter),
    listHref: dataRecordsHref(filter),
    navigate,
    list: listRef,
  });

  async function load(append: boolean) {
    if (append && (list?.next == null || busy)) return;
    if (!append) {
      focusRow.current = null;
      // The local source filter can change without changing the reader request.
      listSession.current.invalidate();
    }
    const token = ++reads.current;
    const start = append ? (list?.next ?? 0) : 0;
    setBusy(true);
    // Every conversation is listed by the reader itself. A search or a source
    // filter is over messages, and so is an older reader's list by person.
    if (byPerson && !search.q && !source && unlistedReader.current !== reader) {
      const result = await listSession.current.run(reader, {
        method: "conversations",
        offset: start,
        limit: CONVERSATIONS_PAGE,
      });
      if (!result || token !== reads.current) return;
      if (
        result.state === "invalid" &&
        result.unsupported === "conversations"
      ) {
        unlistedReader.current = reader;
        // The next page of conversations is no page of messages.
        if (append) return void load(false);
      } else {
        setBusy(false);
        setList((previous) =>
          withConversations(
            append && previous?.key === key && previous.reader === reader
              ? previous
              : { key, reader, items: [], total: null, next: 0, failure: null },
            result,
          ),
        );
        return;
      }
    }
    const found: DataRecord[] = [];
    let offset: number | null = start;
    let total = append ? (list?.total ?? null) : null;
    let pages = 0;
    let failure: Failure | null = null;
    let sourceOnReader = source !== null && legacyReader.current !== reader;
    let keepExisting = append;
    do {
      const result: DataResult | null = await listSession.current.run(reader, {
        method: "search",
        q: search.q,
        offset,
        limit: byPerson ? PEOPLE_PAGE : RECORDS_PAGE,
        ...(DATA_KINDS[kind].reader ? { kind: DATA_KINDS[kind].reader } : {}),
        ...(sourceOnReader && source ? { source } : {}),
      });
      if (!result || token !== reads.current) return;
      if (result.state !== "ready") {
        if (
          sourceOnReader &&
          result.state === "invalid" &&
          result.unsupported === "source-filter"
        ) {
          legacyReader.current = reader;
          sourceOnReader = false;
          // A filtered offset cannot continue in an unfiltered result set.
          keepExisting = false;
          found.length = 0;
          offset = 0;
          total = null;
          pages = 0;
          if (focusRow.current !== null) focusRow.current = 0;
          continue;
        }
        failure = result;
        break;
      }
      const items = parseItems(result.data, parseRecord);
      if (
        sourceOnReader &&
        (result.data.source !== source ||
          items.some((item) => item.source !== source))
      ) {
        failure = {
          state: "invalid",
          message: "The reader did not apply the requested source.",
        };
        break;
      }
      found.push(
        ...(source ? items.filter((item) => item.source === source) : items),
      );
      total = typeof result.data.total === "number" ? result.data.total : null;
      try {
        offset = nextDataOffset(result.data.next_offset, offset);
      } catch {
        failure = {
          state: "invalid",
          message: "The reader returned an invalid continuation.",
        };
        // Repeat this page after retry. Existing results are deduplicated below.
        break;
      }
      pages += 1;
    } while (
      source &&
      !sourceOnReader &&
      offset !== null &&
      found.length < SOURCE_PAGE_FILL &&
      pages < SOURCE_PAGE_READS
    );
    setBusy(false);
    setList((previous) => {
      const base =
        keepExisting && previous?.key === key && previous.reader === reader
          ? previous.items
          : [];
      const seen = new Set(base.map((item) => item.id));
      const items = [...base];
      for (const item of found) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
      return {
        key,
        reader,
        items,
        total:
          source && !sourceOnReader
            ? offset === null
              ? items.length
              : null
            : total,
        next: offset,
        failure,
      };
    });
  }

  async function open(recordId: string) {
    // The record already open stays, marked busy, until the next one is read.
    const swapping = record !== null && record.id !== recordId;
    setFailure(null);
    setMoreFailed(false);
    setDetailBusy(true);
    const next = await detailSession.current.run(reader, {
      method: "get",
      id: recordId,
    });
    if (!next) return;
    setDetailBusy(false);
    const parsed = next.state === "ready" ? parseRecord(next.data) : null;
    setRecord(parsed);
    if (!parsed)
      setFailure(
        next.state === "ready" ? { state: "invalid", message: "" } : next,
      );
    if (!swapping) return;
    // The next record is read from its start, in the panel or as the page.
    if (panel.current) panel.current.scrollTop = 0;
    if (!split) pageTop();
  }

  async function more() {
    if (!record || record.nextBodyOffset === null) return;
    const current = record;
    const offset = record.nextBodyOffset;
    setDetailBusy(true);
    setMoreFailed(false);
    const next = await detailSession.current.run(reader, {
      method: "get",
      id: current.id,
      body_offset: offset,
    });
    if (!next) return;
    setDetailBusy(false);
    try {
      if (next.state !== "ready") throw new Error("unreadable");
      setRecord(parseRecord(appendDataBody(current.raw, next.data)));
    } catch {
      setMoreFailed(true);
    }
  }

  // The list, whenever it is shown and its query or filters change.
  useEffect(() => {
    if (
      !listShown ||
      (loaded.current?.key === key && loaded.current.reader === reader)
    )
      return;
    loaded.current = { key, reader };
    void load(false);
    // `key` stands for the query and filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, listShown, reader]);

  // A busy day of texts folds to one row, so a page can come back nearly
  // empty. Each page waits for the one before, as mini answers one at a time.
  const folded = rows && list ? list.items.length - rows.length : 0;
  const short =
    byDay &&
    folded > 0 &&
    rows!.length < FILL_ROWS &&
    list!.next !== null &&
    list!.next < RECORDS_PAGE * FILL_PAGES &&
    !list!.failure;
  useEffect(() => {
    if (listShown && short && !busy) void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listShown, short, busy, list]);

  // The record, whenever the route names one.
  useEffect(() => {
    if (id) void open(id);
    else {
      detailSession.current.invalidate();
      setRecord(null);
      setFailure(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(
    () => () => {
      reads.current += 1;
      listSession.current.invalidate();
      detailSession.current.invalidate();
    },
    [],
  );

  useEffect(() => {
    onCount?.(
      list && !list.failure ? (list.total ?? undefined) : undefined,
      list?.chats ? CONVERSATIONS : RECORDS,
    );
  }, [list, onCount]);

  // After Load more, focus moves to the first new row.
  useEffect(() => {
    if (focusRow.current === null) return;
    const index = focusRow.current;
    focusRow.current = null;
    listRef.current
      ?.querySelectorAll<HTMLElement>("[data-row-link]")
      [index]?.focus();
  }, [list]);

  const reset = () => {
    setSearchKey((key) => key + 1);
    setSearch(({ n }) => ({ q: "", n: n + 1 }));
    if (kind !== "all" || source)
      navigate(dataRecordsHref(), { replace: true });
  };
  useEffect(() => {
    if (searchKey) listRef.current?.querySelector("input")?.focus();
  }, [searchKey]);
  const filtered = Boolean(search.q || kind !== "all" || source);

  // By person, any message of an open conversation marks its row.
  const openChat = record?.id === id ? record?.conversation?.id : undefined;
  const openRow =
    byPerson && openChat
      ? rows?.find((row) => row.conversation?.id === openChat)?.id
      : undefined;
  const columns = recordColumns({
    href: (item) => dataRecordHref(item.id, filter),
    onSelect: (item, trigger) => select(item.id, trigger),
    selectedId: openRow ?? id,
    controls: id ? detailId : undefined,
    byDay,
  });
  const unplaced =
    list?.chats?.unplaced &&
    `${countText(list.chats.unplaced, ["message has", "messages have"])} no conversation saved. By day lists every message.`;
  const continueSearch = () => {
    if (busy) return;
    // Texts to yourself stay last, so the new rows start before them.
    focusRow.current =
      rows?.filter((row) => !byPerson || !row.conversation?.self).length ?? 0;
    void load(true);
  };

  return (
    <SourceNamesContext value={names}>
      <SplitView
        className="data-records"
        listClassName="data-records-list"
        list={
          <VStack gap={4} ref={listRef}>
            <RecordsToolbar
              route={route}
              navigate={navigate}
              searchKey={searchKey}
              sourceCatalogComplete={sourceCatalog.status === "ready"}
              counts={counts}
              grouping={byPerson ? "person" : "day"}
              onGrouping={setGrouping}
              query={search.q}
              onSearch={(q) => setSearch(({ n }) => ({ q, n: n + 1 }))}
              onClear={() => setSearch(({ n }) => ({ q: "", n: n + 1 }))}
              busy={busy}
              onReset={filtered ? reset : undefined}
            />
            {!list ? (
              <LoadingSkeleton
                label="records"
                rows={LOADING_PAGE_ROWS}
                lines="phone"
                grouped={byDay}
                columns={columns}
              />
            ) : list.failure && !list.items.length ? (
              <ReadNotice result={list.failure} onRetry={continueSearch}>
                <RecordsLoading byDay={byDay} />
              </ReadNotice>
            ) : list.items.length ? (
              <VStack gap={3} aria-busy={busy}>
                <DataTable
                  tableId="data-records"
                  phoneDetails
                  searchActive={filtered}
                  rows={items!}
                  rowKey="id"
                  columns={columns}
                  groupBy={byDay ? (row) => recordDay(row) : undefined}
                  collapsibleGroups={false}
                  groupLabel={(key) =>
                    key === "undated" ? (
                      "No occurrence date"
                    ) : key.startsWith("partial:") ? (
                      key.slice(8)
                    ) : (
                      <DayLabel day={key} />
                    )
                  }
                  label={
                    search.q
                      ? "Search results"
                      : byPerson
                        ? "People"
                        : "Recent records"
                  }
                  noun={list.chats ? CONVERSATIONS : RECORDS}
                />
                {list.next === null && unplaced && (
                  <Text color="secondary">{unplaced}</Text>
                )}
                {list.failure && (
                  <InlineNotice
                    tone="warning"
                    title="More records unreadable"
                  />
                )}
                {list.next !== null && (
                  <HStack>
                    <Button
                      label={list.failure ? "Retry more records" : "Load more"}
                      size="sm"
                      variant="secondary"
                      isLoading={busy}
                      onClick={continueSearch}
                    />
                  </HStack>
                )}
              </VStack>
            ) : list.next !== null ? (
              <InlineNotice
                tone="info"
                title="More records to search"
                icon={MagnifyingGlassIcon}
                action={
                  <Button
                    label="Load more"
                    size="sm"
                    variant="secondary"
                    isLoading={busy}
                    onClick={continueSearch}
                  />
                }
              />
            ) : (
              <StateNotice
                kind="empty"
                title={
                  list.chats
                    ? "No conversations"
                    : filtered
                      ? "No matching records"
                      : "No records yet"
                }
                description={unplaced || undefined}
                action={
                  filtered ? (
                    <Button label="Clear filters" size="sm" onClick={reset} />
                  ) : undefined
                }
              />
            )}
          </VStack>
        }
        panel={
          id && (
            <RecordPanel
              id={detailId}
              panelRef={panel}
              record={record}
              stale={record !== null && record.id !== id}
              busy={detailBusy}
              failure={failure}
              moreFailed={moreFailed}
              onMore={() => void more()}
              onRetry={() => void open(id)}
              onClose={close}
              reader={reader}
              onOpen={select}
            />
          )
        }
      />
    </SourceNamesContext>
  );
}
