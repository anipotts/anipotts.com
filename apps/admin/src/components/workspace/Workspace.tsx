/**
 * The admin workspace kit: the page header, filter bar, table, row, cells,
 * state badges, detail lists, notices, loading skeleton, detail panel, times
 * and tier mark that Content, Data and Observability all render with.
 * Styling lives in workspace.css under `workspace-*` names, so a list looks
 * and behaves the same wherever it appears. Display names, app tiles and
 * device tiles come from lib/naming.ts; text formats from ./format.ts.
 *
 * The API, in the order a page uses it:
 *
 * | piece           | what it takes                                          |
 * |-----------------|--------------------------------------------------------|
 * | WorkspacePage   | title, count beside the H1, meta, badge, actions,      |
 * |                 | `status` beside the clock                              |
 * | FilterBar       | `search` (live, debounced) and FilterMenu children     |
 * | FilterMenu      | an icon-only menu: label, current value, isActive      |
 * | DataTable       | rows and Columns, `groupBy`, `foldGroup`               |
 * | RowTitle        | the lead cell: `mark` tile, title, line 2              |
 * | StateCell       | a state column's cell: never empty                     |
 * | StateBadge      | `domain` and `state`; default states render no chip    |
 * | StateTransition | `from` as a word, `to` as a badge if it is a problem   |
 * | HistoryList | one record's changes, runs or revisions, newest first     |
 * | badgeFor        | the one state table: label, tone, isDefault, glyph     |
 * | DetailText      | a short detail that truncates, full text on hover      |
 * | Figure          | a count, with its noun when it has one                 |
 * | Duration        | a run's length: "84ms", "1m 24s"                       |
 * | DueTime         | the next run: "in 12m", "due now", "3m overdue"        |
 * | RelativeTime    | a live relative time with the absolute one as tooltip  |
 * | DayLabel        | a day group's heading: Today, Yesterday, Mon, Sep 21   |
 * | DayHeader       | the same as a heading, for lists that are not tables   |
 * | DefinitionList  | label and value pairs in two columns, stacked on phones|
 * | ValueChips      | an object as key and value chips, app keys as tiles    |
 * | CopyValue       | a short id or hash with a copy button                  |
 * | TechnicalSection| ids and hashes, collapsed, each with a copy button     |
 * | StateNotice     | stands in for an empty, unconnected or failed table    |
 * | PartDown        | names what failed above the page's still layout        |
 * | Withheld        | a private value's place while Hide private is on       |
 * | Board, Tile     | one box per page or fact, each a set size              |
 * | TierMark        | a tier as a globe, shield or lock glyph                |
 * | Chart           | bars for a day's total, a line for a reading, with the |
 * |                 | chosen point read out above; ChartSpark for a row      |
 * | ChartKey        | what each chart colour stands for, in words            |
 *
 * The table convention. The lead column (RowTitle) is the one flexible
 * column; a table may add one more flexible column, a DetailText, and the
 * two share the width the fixed columns leave, so there is no dead middle and
 * nothing overflows. Every other column is fixed at a CELL_WIDTHS width so the
 * same kind of column lines up across sections: the state (StateCell), times
 * (RelativeTime, DueTime), figures and durations (`numeric`, right-aligned in
 * tabular figures) and a lone tile such as a device, whose header is for
 * assistive technology only. No word is ever cut: a title too long for its
 * column wraps at a space, a DetailText with `lines` ends after a whole
 * word, and other cells stay on one line. What fits is decided once, in
 * table-layout.ts.
 * Grouped rows take `groupBy` and a `groupLabel` (DayLabel for activity);
 * `foldGroup` names the group that sits last and starts folded, such as
 * sources that were never connected.
 *
 * Tile tokens for a `mark`: `--row-mark-size` (24px, 28px at compact),
 * `--row-mark-glyph` (16px, 18px) and `--row-mark-radius` (0.3 of the size,
 * BrandTile's corner: 7.2px, 8.4px at compact). The page gutter is
 * `--admin-gutter` from styles/shell.css (12px at compact); compact lists
 * bleed past it.
 *
 * Layout ranges come from lib/breakpoints.ts: compact <= 640, medium 641 to
 * 1023, large 1024 to 1439, wide >= 1440. At compact a table is a full-bleed
 * list of two-line rows: the lead column only, with the header kept for
 * assistive technology, and no count strip.
 *
 * Each part lives in its own file beside this one; import it from here.
 */
// The kit's styles follow the tile's, so its own sizes win.
import "../brand-tile.css";
import "./workspace.css";
import "../../themes/chart-colors.css";
import "./chart.css";
export { WorkspacePage, WorkspaceSection } from "./page";
export { easternClockText, easternClockTitle, EasternClock } from "./clock";
export { StickyBar } from "./sticky";
export { SEARCH_DEBOUNCE_MS, FilterBar, FilterMenu } from "./filters";
export {
  Board,
  BoardCell,
  Tile,
  TileBars,
  TileDots,
  TileDown,
  TileFigure,
  TileLines,
  type DotTone,
} from "./Board";
export {
  type Column,
  CELL_WIDTHS,
  type DataTableProps,
  DataTable,
  LOADING_PAGE_ROWS,
  LoadingSkeleton,
} from "./table";
export { TitleText, RowTitle } from "./row";
export {
  type Tone,
  type BadgeDomain,
  badgeFor,
  StateBadge,
  StateCell,
  StateTransition,
  PendingChangesIndicator,
  TierMark,
} from "./state";
export { WordSafeText, DetailText, Figure, Duration } from "./cells";
export { DueTime, DayLabel, DayHeader, RelativeTime } from "./time";
export { StateNotice, InlineNotice } from "./notice";
export {
  CoverProvider,
  HiddenBadge,
  Loading,
  LoadingFacts,
  LoadingMeta,
  LoadingTitle,
  PartDown,
  Private,
  Still,
  useCovered,
  Withheld,
  WithheldText,
} from "./still";
export {
  FactSection,
  DefinitionList,
  HistoryList,
  RecordDetails,
  CopyValue,
  TechnicalSection,
  ValueChips,
} from "./details";
export {
  type FixtureOrigin,
  SAMPLE_ORIGIN,
  FixtureOriginContext,
  SampleBadge,
} from "./sample";
export {
  AdminUIProvider,
  useOpenAIUI,
  AdminMenuContent,
  AdminPortalScope,
} from "./AdminUI";
export {
  type ChartKind,
  type ChartPoint,
  type ChartTone,
  Chart,
  ChartKey,
  ChartSpark,
} from "./Chart";
export { RecordHeader } from "./RecordHeader";
export { PublishingReviewPanel } from "./PublishingReviewPanel";
export { ContentRecordMark } from "./ContentRecordMark";
export { VStack as WorkspaceStack } from "@astryxdesign/core/VStack";
export { Heading as WorkspaceHeading } from "@astryxdesign/core/Heading";
export {
  Button as WorkspaceButton,
  Banner as WorkspaceBanner,
  FileInput as WorkspaceFileInput,
} from "./WorkspaceControls";
