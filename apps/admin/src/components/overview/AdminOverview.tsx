import { Button } from "@astryxdesign/core/Button";
import { useMemo, useState, type ReactNode } from "react";
import {
  careerDestination,
  sidebarDestination,
  wikiDestination,
} from "../astryx/UnifiedSidebar";
import {
  opsAlertRows,
  useOpsData,
  type OpsViewProps,
} from "../observability/ObservabilityWorkspace";
import { opsEventsGap, type OpsData } from "../observability/frame";
import { opsServices, type OpsServiceView } from "../../lib/ops-v1";
import { opsDayCounts, opsNeed, opsPaused } from "../../lib/ops-insights";
import { opsUnverified } from "../../lib/ops-view";
import { displayName } from "../../lib/naming";
import type { OpsStatusState } from "../../lib/ops-reader";
import { READER_HOP_TITLES } from "../../lib/reader-reach";
import { DataReadSession } from "../../lib/data-read-session";
import type { DataFixture } from "../../lib/data-fixture-reader";
import type { PrivateReaderSession } from "../../lib/private-reader-client";
import { sharedPrivateSession } from "../../lib/private-session-store";
import {
  parsePanel,
  readPanel,
  sharedPanelSession,
  type Panel,
} from "../../lib/private-reader-panel";
import {
  panelLevel,
  panelNoun,
  panelValue,
  rangeDays,
} from "../../lib/panel-summary";
import {
  createFixtureWikiReader,
  createPrivateWikiReader,
  type WikiIndex,
} from "../../lib/private-reader-wiki";
import type {
  LibrarySummary,
  OverviewContentSnapshot,
} from "../../lib/overview-inventory";
import { recordLine } from "../../lib/record-line";
import { useHidePrivate } from "../../lib/hide-private";
import {
  Board,
  BoardCell,
  Tile,
  TileBars,
  TileDots,
  TileDown,
  TileFigure,
  TileLines,
  type DotTone,
  HiddenBadge,
  RelativeTime,
  SampleBadge,
  WorkspacePage,
} from "../workspace/Workspace";
import { dayKey } from "../workspace/format";
import { useDataSession, type DataSession } from "../data/useDataSession";
import {
  foldConversations,
  parseItems,
  parseRecord,
  recordMark,
  type DataSourceRow,
  type RecordRow,
} from "../data/data-model";
import { OccurredTime } from "../data/RecordsView";
import { readSourceCatalog } from "../data/source-catalog";
import { holdsRecords, sourceRows } from "../data/sources-model";
import { NextStep } from "../career/NextStep";
import {
  DAILY_TARGET,
  useCareerSnapshot,
  type CareerSnapshot,
} from "../career/career-snapshot";
import { useBoardRead, type BoardOwner, type BoardRead } from "./board-reads";

const pages = {
  alerts: sidebarDestination("alerts"),
  activity: sidebarDestination("activity"),
  status: sidebarDestination("status"),
  health: sidebarDestination("health"),
  records: sidebarDestination("records"),
  sources: sidebarDestination("sources"),
  website: sidebarDestination("website"),
  writing: sidebarDestination("writing"),
  work: sidebarDestination("work"),
};

/** What a tile takes from its page: its name, address and icon. */
const tileOf = ({ label, href, icon }: typeof careerDestination) => ({
  name: label,
  href,
  icon,
});

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** A read's tile: bars on the way or while hidden, what failed when it did,
 * then its values. */
function readTile<T>(
  read: BoardRead<T>,
  down: string | null,
  covered: boolean,
  draw: (value: T | null) => ReactNode,
) {
  if (down)
    return { state: "ready" as const, children: <TileDown>{down}</TileDown> };
  if (covered) return { state: "hidden" as const, children: draw(null) };
  if (read.status === "failed")
    return {
      state: "ready" as const,
      children: <TileDown>Couldn’t load</TileDown>,
    };
  return read.status === "ready"
    ? { state: "ready" as const, children: draw(read.value) }
    : { state: "loading" as const, children: draw(null) };
}

/** Why a private session has nothing to read, in a tile's few words. */
function sessionDown({ status, reason }: DataSession): string | null {
  if (status === "off") return "Not connected";
  if (status !== "cleared") return null;
  if (reason === "denied") return "Access refused";
  return reason === "logout" ? "Signed out" : "Can’t be reached";
}

function CareerTile({
  enabled,
  career,
}: {
  enabled: boolean;
  career: CareerSnapshot;
}) {
  const { snapshot, status, covered } = career;
  const counted = snapshot?.day === dayKey(Date.now());
  return (
    <Tile
      {...tileOf(careerDestination)}
      state={
        !enabled
          ? "ready"
          : covered
            ? "hidden"
            : snapshot || status === "unavailable"
              ? "ready"
              : "loading"
      }
    >
      {!enabled ? (
        <TileDown>Not connected</TileDown>
      ) : covered ? (
        <TileFigure figure={null} caption={null} />
      ) : snapshot ? (
        <TileFigure
          figure={
            counted
              ? `${snapshot.submitted} of ${DAILY_TARGET}`
              : `${DAILY_TARGET} to send`
          }
          caption={counted ? "sent today" : "none counted yet today"}
        />
      ) : status === "unavailable" ? (
        <TileDown>Tracker unavailable</TileDown>
      ) : (
        <TileFigure figure={null} caption={null} />
      )}
    </Tile>
  );
}

/** Ops reads that failed, in a tile's few words. An unreachable reader names
 * the hop that failed (A-26). */
function opsDown(state: OpsStatusState): string | null {
  switch (state.connection) {
    case "unissued":
      return READER_HOP_TITLES.unissued;
    case "unreachable":
      return READER_HOP_TITLES[state.hop ?? "reader"];
    case "unavailable":
      return "No current snapshot";
    case "rejected":
      return "Snapshot rejected";
    case "denied":
      return "Access refused";
    case "ended":
      return "Session ended";
    default:
      return null;
  }
}

/**
 * Alerts, Status and Activity, from one read of ops. None of them reads as
 * all clear unless it is known to be: a reader that is down, a sampler that
 * stopped and events that are not current each say so instead, and an entry
 * never proven (a restore drill that never ran) is named.
 */
function useOpsTiles(data: OpsData, enabled: boolean, now?: number) {
  const services = useMemo(
    () => (data.snapshot ? opsServices(data.snapshot) : []),
    [data.snapshot],
  );
  const gap = opsEventsGap(data);
  const firing = useMemo(
    () =>
      opsAlertRows(gap ? null : data.events, data.snapshot).filter(
        (row) => row.status === "firing",
      ),
    [gap, data.events, data.snapshot],
  );
  const days = useMemo(
    () =>
      data.events && !gap
        ? opsDayCounts(
            data.events.recent,
            now ?? data.fixedNow ?? Date.now(),
            DAYS,
          )
        : null,
    // Counted when the events change, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.events, gap],
  );
  const off = !enabled && !data.fixtureMode;
  const down = data.sessionLocked
    ? "Session ended"
    : off
      ? "Not connected"
      : data.fixtureMode
        ? null
        : opsDown(data.state);
  const pending =
    !down &&
    !data.fixtureMode &&
    (data.state.eventsInitial === "pending" || !data.snapshot);
  return { services, firing, days, gap, down, pending };
}
type OpsTiles = ReturnType<typeof useOpsTiles>;
const DAYS = 14;

function Stopped({ data }: { data: OpsData }) {
  return (
    <>
      Last checked{" "}
      <RelativeTime value={data.snapshot!.generated_at} now={data.fixedNow} />
    </>
  );
}

function AlertsTile({ ops, data }: { ops: OpsTiles; data: OpsData }) {
  const { firing, services, gap, down, pending } = ops;
  const unverified = services.filter(opsUnverified).length;
  const first = firing[0];
  // No icon stands beside it here, so it keeps the app's name that a row
  // leaves to the icon: "WhatsApp sync", not "Sync".
  const entry = services.find(({ id }) => id === first?.subject);
  const name = entry
    ? displayName(entry.name, {}, { text: true })
    : first?.name;
  const stopped = data.stopped && data.snapshot;
  const figure = pending
    ? null
    : down
      ? "Not known"
      : firing.length
        ? `${firing.length} open`
        : stopped || gap
          ? "Not known"
          : "None open";
  const caption = pending ? null : down ? (
    down
  ) : stopped ? (
    <Stopped data={data} />
  ) : first ? (
    firing.length > 1 ? (
      `${name} and ${firing.length - 1} more`
    ) : (
      name
    )
  ) : gap ? (
    gap
  ) : unverified ? (
    `${unverified} never proven`
  ) : (
    "All clear"
  );
  return (
    <Tile
      {...tileOf(pages.alerts)}
      tone={!pending && !down && firing.length ? "bad" : undefined}
      state={pending ? "loading" : "ready"}
    >
      <TileFigure figure={figure} caption={caption} />
    </Tile>
  );
}

function dot(service: OpsServiceView): DotTone {
  // Asleep needs nothing from anyone, and is not running either.
  if (service.status.state === "asleep") return "rest";
  switch (opsNeed(service)) {
    case "attention":
      return "bad";
    case "none":
      return "good";
    default:
      return "rest";
  }
}

function StatusTile({ ops, data }: { ops: OpsTiles; data: OpsData }) {
  const { services, down, pending } = ops;
  const known = !down && !pending;
  // Problems first, so none is among the ones that do not fit.
  const order: readonly DotTone[] = ["bad", "good", "rest"];
  const tones = services
    .map(dot)
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const watched = services.filter((service) => !opsPaused(service)).length;
  const running = tones.filter((tone) => tone === "good").length;
  return (
    <Tile {...tileOf(pages.status)} state={pending ? "loading" : "ready"}>
      {down ? (
        <TileDown>{down}</TileDown>
      ) : (
        <TileDots
          tones={!known ? null : data.stopped ? tones.map(() => "rest") : tones}
          caption={
            !known ? null : data.stopped ? (
              <Stopped data={data} />
            ) : (
              `${running} of ${watched} running`
            )
          }
        />
      )}
    </Tile>
  );
}

function ActivityTile({ ops }: { ops: OpsTiles }) {
  const { days, gap, down, pending } = ops;
  const why = down ?? (pending ? null : gap);
  return (
    <Tile
      {...tileOf(pages.activity)}
      span="phone"
      state={pending ? "loading" : "ready"}
    >
      {why ? (
        <TileDown>{why}</TileDown>
      ) : (
        <TileBars
          count={DAYS}
          values={
            days?.map((day) => (day.recorded ? day.changes : null)) ?? null
          }
          caption={days && `${plural(days.at(-1)!.changes, "change")} today`}
        />
      )}
    </Tile>
  );
}

const LINES = 3;
/** Enough records that a busy chat, which folds to one row, still leaves
 * three things to show. */
const RECORDS_READ = 60;

function RecordLines({ rows }: { rows: RecordRow[] | null }) {
  return (
    <TileLines
      lines={
        rows &&
        rows.slice(0, LINES).map((record) => {
          const { name } = recordMark(record);
          const words = recordLine(record, name);
          return {
            key: record.id,
            text: words && words !== name ? `${name}: ${words}` : name,
            time: <OccurredTime record={record} />,
          };
        })
      }
    />
  );
}

/** The first reading that adds up over a day, such as steps. Its page has the
 * rest. */
const HEALTH_DAYS = 14;
function HealthBars({ panel }: { panel: Panel | null }) {
  if (!panel)
    return <TileBars values={null} count={HEALTH_DAYS} caption={null} />;
  const days = rangeDays(panel.today, HEALTH_DAYS).reverse();
  const metric = panel.metrics.find(
    ({ kind, detail, values }) =>
      kind === "total" && !detail && days.some((day) => values.has(day)),
  );
  if (!metric) return <TileDown>Nothing in the last two weeks</TileDown>;
  const { average } = panelLevel(panel.today, metric, HEALTH_DAYS);
  const unit = metric.unit ? "" : ` ${panelNoun(metric)}`;
  return (
    <TileBars
      count={HEALTH_DAYS}
      values={days.map((day) => metric.values.get(day) ?? null)}
      caption={
        average === null
          ? metric.label
          : `${panelValue(metric, average)}${unit} a day`
      }
    />
  );
}

/** The articles that changed last, each once. */
function WikiLines({ index }: { index: WikiIndex | null }) {
  const lines = useMemo(() => {
    if (!index) return null;
    const titles = new Map(
      index.articles.map(({ slug, title }) => [slug, title]),
    );
    const seen = new Map<string, string>();
    for (const { slug, at } of index.recent)
      if (titles.has(slug) && !seen.has(slug)) seen.set(slug, at);
    return [...seen].slice(0, LINES).map(([slug, at]) => ({
      key: slug,
      text: titles.get(slug)!,
      time: (
        <span className="board-phone-only">
          <RelativeTime value={at} />
        </span>
      ),
    }));
  }, [index]);
  return lines?.length === 0 ? (
    <TileDown>No articles yet</TileDown>
  ) : (
    <TileLines lines={lines} />
  );
}

function LibraryTile({
  destination,
  library,
  noun,
  loading,
  failed,
  partial,
}: {
  destination: typeof careerDestination;
  library?: LibrarySummary;
  noun: string;
  loading: boolean;
  failed: boolean;
  /** Private drafts could not all be read, so a count of them would be low. */
  partial: boolean;
}) {
  const waiting = !library && loading;
  return (
    <Tile {...tileOf(destination)} state={waiting ? "loading" : "ready"}>
      {!library && !waiting ? (
        <TileDown>{failed ? "Couldn’t load" : "Not connected"}</TileDown>
      ) : (
        <TileFigure
          figure={
            library
              ? library.drafts
                ? plural(library.drafts, "draft")
                : plural(library.records - library.drafts, noun)
              : null
          }
          caption={
            !library ? null : partial ? (
              "Some drafts didn’t load"
            ) : library.changed ? (
              `${library.changed} with changes`
            ) : library.updatedAt ? (
              <>
                Edited <RelativeTime value={library.updatedAt} />
              </>
            ) : (
              "Nothing yet"
            )
          }
        />
      )}
    </Tile>
  );
}

/** A development sample belongs to the page that shows it. */
const sampleOwner = (): BoardOwner => ({
  getState: () => ({
    status: "ready",
    credential: { credential: "sample", scope: [], expiresAt: 0 },
  }),
  subscribe: () => () => false,
});

/**
 * One thing first, on a board: the job search's next step, then a tile for
 * every page with the one thing worth knowing from it. Each tile reads on its
 * own and says on its own what it could not read, so one slow or failed read
 * never holds or moves the others. Records are read first; the rest of the
 * private reads wait for them, since they share one small machine.
 */
export function AdminOverview({
  content,
  contentLoading = false,
  contentFailed = false,
  dataEnabled,
  careerEnabled = false,
  panelsEnabled = false,
  knowledgeEnabled = false,
  dataFixture,
  session: injected,
  panelSession: injectedPanels,
  fetch: fetcher,
  ...opsProps
}: {
  content?: Pick<OverviewContentSnapshot, "libraries" | "contentInventory">;
  contentLoading?: boolean;
  contentFailed?: boolean;
  dataEnabled: boolean;
  careerEnabled?: boolean;
  panelsEnabled?: boolean;
  knowledgeEnabled?: boolean;
  dataFixture?: DataFixture;
  session?: PrivateReaderSession;
  panelSession?: PrivateReaderSession;
  fetch?: typeof fetch;
} & OpsViewProps) {
  const covered = useHidePrivate();
  const career = useCareerSnapshot(careerEnabled);
  const opsData = useOpsData(opsProps, true);
  const ops = useOpsTiles(opsData, opsProps.enabled, opsProps.now);

  const [sample] = useState(sampleOwner);
  const data = useDataSession({
    enabled: dataEnabled,
    fixture: dataFixture,
    session: injected,
    fetch: fetcher,
  });
  const [panels] = useState(
    () =>
      injectedPanels ??
      (typeof window === "undefined" ? undefined : sharedPanelSession()),
  );
  const healthOn = dataEnabled && panelsEnabled && !dataFixture;
  const healthSession = useDataSession({
    enabled: healthOn,
    session: panels,
    fetch: fetcher,
  });
  const reader = data.reader;
  const owner =
    !reader || data.status !== "ready"
      ? null
      : dataFixture
        ? sample
        : (injected ?? sharedPrivateSession());
  // Hidden, none of these is asked for at all.
  const open = covered ? null : owner;

  const records = useBoardRead(open, "records", async () => {
    const result = await new DataReadSession().run(reader!, {
      method: "search",
      q: "",
      offset: 0,
      limit: RECORDS_READ,
    });
    if (!result) return undefined;
    if (result.state !== "ready") throw new Error("records_unavailable");
    return foldConversations(parseItems(result.data, parseRecord));
  });
  const down = sessionDown(data);
  // Health has a session of its own, so records that can never be asked for
  // do not hold it.
  const settled = down !== null || records.status !== "loading";
  const turn = settled ? open : null;
  const sources = useBoardRead<DataSourceRow[]>(turn, "sources", async () => {
    const catalog = await readSourceCatalog(reader!, new DataReadSession());
    if (!catalog) return undefined;
    if (catalog.failure || catalog.incomplete)
      throw new Error("sources_unavailable");
    return catalog.sources;
  });
  const wikiFixture = dataFixture?.wiki;
  const wikiOn = dataFixture ? Boolean(wikiFixture) : knowledgeEnabled;
  const wiki = useBoardRead(
    wikiOn && sources.status !== "loading" ? turn : null,
    "wiki",
    (signal) =>
      (wikiFixture
        ? createFixtureWikiReader(wikiFixture)
        : createPrivateWikiReader(injected ?? sharedPrivateSession(), {
            fetch: fetcher,
          })
      ).index(signal),
  );
  const healthFixture = dataFixture?.panels?.health;
  const health = useBoardRead(
    !settled || covered
      ? null
      : healthFixture
        ? owner
        : healthSession.status === "ready"
          ? panels!
          : null,
    "health",
    async (signal) =>
      healthFixture
        ? parsePanel(healthFixture, "health")
        : readPanel(panels!, "health", { fetch: fetcher, signal }),
  );

  const sourceTile = readTile(sources, down, covered, (rows) => {
    if (!rows) return <TileFigure figure={null} caption={null} />;
    // A stopped sampler's states are only last known, so nothing is judged.
    const jobs =
      opsData.snapshot && !opsData.stopped
        ? new Map(
            opsServices(opsData.snapshot).map(({ id, status }) => [id, status]),
          )
        : null;
    const now = opsProps.now ?? opsData.fixedNow ?? Date.now();
    const groups = sourceRows(rows, jobs, now).map(({ group }) => group);
    const held = groups.filter(holdsRecords).length;
    const attention = groups.filter((group) => group === "attention").length;
    const live = groups.filter((group) => group === "live").length;
    return (
      <TileFigure
        figure={plural(held, "source")}
        caption={
          attention
            ? `${attention} need${attention === 1 ? "s" : ""} you`
            : `${live} syncing`
        }
      />
    );
  });
  const drafts = content?.contentInventory.drafts;
  const library = {
    loading: contentLoading,
    failed:
      contentFailed || content?.contentInventory.published === "unavailable",
    partial: drafts === "partial" || drafts === "unavailable",
  };
  const libraries =
    content?.contentInventory.published === "unavailable"
      ? undefined
      : content?.libraries;

  return (
    <WorkspacePage
      title="Overview"
      actions={
        (opsProps.enabled || opsData.fixtureMode) && (
          <Button
            label="Project pickup"
            href="/?pickup=1"
            variant="secondary"
          />
        )
      }
      badge={
        <>
          {(dataFixture || opsProps.fixture !== undefined) && (
            // Only the ops tiles can be a replay; records are the samples.
            <SampleBadge
              from={
                opsProps.fixture !== undefined ? ["snapshot", "events"] : []
              }
            />
          )}
          <HiddenBadge />
        </>
      }
    >
      <Board label="Overview">
        <BoardCell span="next">
          <NextStep enabled={careerEnabled} career={career} />
        </BoardCell>
        <CareerTile enabled={careerEnabled} career={career} />
        <AlertsTile ops={ops} data={opsData} />
        <Tile
          {...tileOf(pages.records)}
          span="wide"
          {...readTile(records, down, covered, (rows) =>
            rows?.length === 0 ? (
              <TileDown>No records yet</TileDown>
            ) : (
              <RecordLines rows={rows} />
            ),
          )}
        />
        <Tile
          {...tileOf(pages.health)}
          {...readTile(
            health,
            healthFixture
              ? null
              : dataFixture
                ? "Not connected"
                : sessionDown(healthSession),
            covered,
            (panel) => <HealthBars panel={panel} />,
          )}
        />
        <StatusTile ops={ops} data={opsData} />
        <Tile
          {...tileOf(wikiDestination)}
          span="phone"
          {...readTile(
            wiki,
            down ?? (wikiOn ? null : "Not connected"),
            covered,
            (index) => <WikiLines index={index} />,
          )}
        />
        <LibraryTile
          destination={pages.writing}
          library={libraries?.writing}
          noun="post"
          {...library}
        />
        <LibraryTile
          destination={pages.work}
          library={libraries?.projects}
          noun="project"
          {...library}
        />
        <LibraryTile
          destination={pages.website}
          library={libraries?.pages}
          noun="page"
          {...library}
        />
        <Tile {...tileOf(pages.sources)} {...sourceTile} />
        <ActivityTile ops={ops} />
      </Board>
    </WorkspacePage>
  );
}
