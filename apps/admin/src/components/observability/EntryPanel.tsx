import React, { useMemo } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import {
  BellSimpleRingingIcon,
  PulseIcon,
  RepeatIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { opsFreshness, opsIsHost, type OpsServiceView } from "../../lib/ops-v1";
import type { OpsAlert, OpsTransitionEvent } from "../../lib/ops-events";
import {
  opsAlertStartBound,
  opsIncidentsBySubject,
} from "../../lib/ops-events";
import {
  opsCadenceText,
  opsNextRun,
  opsDetailDisk,
  opsHostFacts,
  opsPlainDetail,
  opsRecordsRuns,
  opsRunHistory,
} from "../../lib/ops-view";
import { durationScale } from "../../lib/chart";
import {
  OPS_DAY_BAD_MS,
  opsHealthyText,
  opsHistory,
  opsRunDays,
  type OpsHistory,
  type OpsRunDay,
} from "../../lib/ops-insights";
import { opsTransitionsFrom } from "../../lib/ops-events";
import { brandMark } from "@anipotts/brand/marks";
import { deviceName, syncedApps } from "../../lib/naming";
import { sentenceCase } from "../../lib/sentence-case";
import { BrandTile } from "../BrandTile";
import { SplitPanel, useSplitView } from "../astryx/SplitView";
import {
  DefinitionList,
  RecordDetails,
  DetailText,
  FactSection,
  HistoryList,
  Duration,
  Figure,
  RelativeTime,
  StateBadge,
  StateCell,
  StateTransition,
  TechnicalSection,
  WordSafeText,
} from "../workspace/Workspace";
import { RecordHeader } from "../workspace/Workspace";
import { Chart, type ChartPoint } from "../workspace/Chart";
import { durationText, secondsText } from "../workspace/format";
import {
  AlertFor,
  AlertStart,
  ClockTime,
  DeviceTile,
  EntryState,
  EntryTile,
  LastRun,
  LastSuccess,
  NextDue,
  PastState,
  RunResult,
  RunbookButton,
  TriggerText,
  entryNaming,
} from "./cells";
import { opsEventsGap, type OpsData } from "./frame";
import { shortDay } from "./HealthStrip";
import { opsSelectionHref } from "./selection";

/** Changes and runs a panel lists, newest first. */
const PANEL_ROWS = 12;
/** Days a panel's charts cover: System keeps 35. */
const PANEL_DAYS = 30;

export const OPS_PANEL_ID = "ops-entry-detail";

/**
 * One entry, beside its list on a wide screen and as the page on a narrow
 * one (SplitView): its state and catalog facts, the runbook as an action,
 * its recent runs, its changes of state and, for an alert, its incidents.
 * The header stays pinned while the body scrolls.
 */
export function EntryPanel({
  service,
  alert,
  data,
  onClose,
  panelRef,
  backLabel,
}: {
  service: OpsServiceView | null;
  /** The alert this panel opens for, on Alerts. */
  alert?: OpsAlert & { name: string; keep?: string; runbook: string | null };
  data: OpsData;
  onClose: () => void;
  panelRef: React.Ref<HTMLElement>;
  backLabel: string;
}) {
  const subject = service?.id ?? alert!.subject;
  const naming = entryNaming(
    service ?? { id: subject, name: alert?.name ?? subject },
    data.names,
  );
  const name = alert?.name ?? naming.name;
  const now = data.fixedNow;
  const transitions = useMemo(
    () =>
      (data.events?.transitions ?? [])
        .filter((event) => event.subject === subject)
        .slice(-PANEL_ROWS)
        .reverse(),
    [data.events, subject],
  );
  const incidents = useMemo(
    () =>
      opsIncidentsBySubject(data.events?.transitions ?? []).get(subject) ?? [],
    [data.events, subject],
  );
  const latest = incidents[0];
  const sameIncident =
    latest &&
    alert &&
    latest.status === alert.status &&
    opsAlertStartBound(latest) === opsAlertStartBound(alert) &&
    latest.resolvedAt === alert.resolvedAt;
  const earlierIncidents = sameIncident ? incidents.slice(1) : incidents;
  const firing = alert
    ? alert.status === "firing"
    : incidents[0]?.status === "firing";
  const runbook = service?.runbook ?? alert?.runbook ?? null;
  const gap = opsEventsGap(data);
  return (
    <SplitPanel
      ref={panelRef}
      id={OPS_PANEL_ID}
      tabIndex={-1}
      aria-label={`${name} details`}
      className="ops-panel"
      onClose={onClose}
      backLabel={backLabel}
      header={
        <PanelHeader
          naming={naming}
          name={name}
          badge={
            alert ? (
              alert.status === "firing" ? (
                <StateCell domain="ops" state={alert.state} />
              ) : (
                <StateBadge domain="alert" state="resolved" />
              )
            ) : service ? (
              <EntryState service={service} cell />
            ) : null
          }
        />
      }
    >
      <VStack gap={6}>
        {alert ? (
          <IncidentFacts alert={alert} data={data} />
        ) : (
          service && <EntryFacts service={service} now={now} />
        )}
        {service && !gap && <PastDays service={service} data={data} />}
        <HStack gap={2} wrap="wrap" className="ops-panel-actions">
          {runbook && <RunbookButton path={runbook} />}
          {alert ? (
            <Button
              label="Open in Status"
              href={opsSelectionHref("/observability/status", "entry", subject)}
              size="sm"
              variant="ghost"
              icon={<PulseIcon weight="regular" aria-hidden="true" />}
            />
          ) : (
            firing && (
              <Button
                label="Open alert"
                href={opsSelectionHref(
                  "/observability/alerts",
                  "alert",
                  subject,
                )}
                size="sm"
                variant="primary"
                icon={
                  <BellSimpleRingingIcon weight="regular" aria-hidden="true" />
                }
              />
            )
          )}
        </HStack>
        {!alert && service && !opsIsHost(service) && (
          <RunHistory service={service} data={data} gap={gap} />
        )}
        {alert && earlierIncidents.length > 0 && (
          <details>
            <summary>Earlier incidents ({earlierIncidents.length})</summary>
            <HistoryList
              label={`${name} incidents`}
              items={earlierIncidents.map((incident) => ({
                key: String(opsAlertStartBound(incident)),
                at: <AlertStart alert={incident} now={now} clock />,
                value:
                  incident.status === "firing" ? (
                    <StateBadge domain="ops" state={incident.state} />
                  ) : (
                    <PastState state={incident.peak} />
                  ),
                end: (
                  <AlertFor
                    alert={incident}
                    now={now}
                    serverNow={data.serverNow}
                  />
                ),
              }))}
            />
          </details>
        )}
        <FactSection title="Changes">
          {gap && <EventsGap text={gap} />}
          {transitions.length ? (
            <ChangeList events={transitions} now={now} label={name} />
          ) : (
            !gap && (
              <p className="ops-muted ops-panel-empty">No changes recorded</p>
            )
          )}
        </FactSection>
        <TechnicalSection
          items={[
            { label: "Catalog ID", value: subject },
            { label: "Runbook path", value: runbook },
          ]}
        />
      </VStack>
    </SplitPanel>
  );
}

/** The entry's last 30 days: how long each had a problem, red past an hour,
 * and how much of the time was healthy. */
function PastDays({
  service,
  data,
}: {
  service: OpsServiceView;
  data: OpsData;
}) {
  const { events, fixedNow, serverNow } = data;
  // The day decides the chart, not the ticking clock of a fixture.
  const now = useMemo(
    () => fixedNow ?? Math.max(serverNow, Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, service],
  );
  const history = useMemo(
    () =>
      opsHistory(
        service,
        events?.transitions ?? [],
        events ? opsTransitionsFrom(events) : null,
        now,
        PANEL_DAYS,
      ),
    [service, events, now],
  );
  const runs = useMemo(
    () => opsRunDays(events?.runs ?? [], service.id, now, PANEL_DAYS),
    [service.id, events, now],
  );
  return (
    <>
      {history.healthy !== null && (
        <FactSection title="Time with problems">
          <ProblemTime history={history} />
        </FactSection>
      )}
      {!opsIsHost(service) && <RunTime days={runs} />}
    </>
  );
}

function ProblemTime({ history }: { history: OpsHistory }) {
  const { days, incidents } = history;
  const total = days.reduce((sum, day) => sum + day.problemMs, 0);
  const note = `Healthy ${opsHealthyText(history.healthy!)} of the last ${days.length} days, ${
    incidents === 0
      ? "no incidents"
      : `${incidents} ${incidents === 1 ? "incident" : "incidents"}`
  }`;
  // Thirty empty days say no more than this line does.
  if (!total) return <p className="ops-past-text">{note}</p>;
  const bad = days.some((day) => day.problemMs > OPS_DAY_BAD_MS);
  return (
    <Chart
      label="Time with problems by day"
      kind="bars"
      points={days.map((day): ChartPoint => {
        const counted = day.state !== null && !(day.paused && !day.problemMs);
        return {
          key: day.day,
          name: shortDay(day.day),
          tick: shortDay(day.day),
          value: counted ? day.problemMs : null,
          text: !counted
            ? day.paused
              ? "Paused"
              : "Not recorded"
            : day.problemMs
              ? durationText(day.problemMs)!
              : "No problems",
          tone: day.problemMs > OPS_DAY_BAD_MS ? "bad" : undefined,
        };
      })}
      scale={durationScale(
        days.map((day) => day.problemMs),
        true,
      )}
      tickText={tickText}
      rest={{ text: durationText(total)!, note }}
      items={
        bad
          ? [
              ["mark", "Up to an hour"],
              ["bad", "Over an hour"],
            ]
          : undefined
      }
    />
  );
}

/** A run's length is one reading, so it is a line. Under three days with a
 * timed run there is no trend, and the run list says it all. */
function RunTime({ days }: { days: OpsRunDay[] }) {
  const timed = days.filter((day) => day.ms !== null);
  if (timed.length < 3) return null;
  const latest = timed.at(-1)!;
  const many = timed.some((day) => day.runs > 1);
  return (
    <FactSection title="Run time">
      <Chart
        label="Run time by day"
        kind="line"
        // A weekly job still draws a line; a longer silence breaks it.
        reach={7}
        points={days.map(({ day, ms, runs }): ChartPoint => ({
          key: day,
          name: shortDay(day),
          tick: shortDay(day),
          value: ms,
          text: ms === null ? "No timed run" : durationText(ms)!,
          note: runs > 1 ? `middle of ${runs} runs` : null,
        }))}
        scale={durationScale(
          timed.map((day) => day.ms!),
          false,
        )}
        tickText={tickText}
        rest={{
          text: durationText(latest.ms)!,
          note: `${many ? "Middle run" : "Latest run"}, ${shortDay(latest.day)}`,
        }}
      />
    </FactSection>
  );
}

const tickText = (ms: number) => (ms === 0 ? "0" : durationText(ms)!);

function PanelHeader({
  naming,
  name,
  badge,
}: {
  naming: ReturnType<typeof entryNaming>;
  name: string;
  badge: React.ReactNode;
}) {
  const split = useSplitView();
  return (
    <RecordHeader
      // As the page the entry is its H1; the page header steps aside.
      level={split ? 2 : 1}
      title={`${name}\n${naming.tooltip}`}
      titleContent={<WordSafeText lines={2}>{name}</WordSafeText>}
      className="ops-panel-header"
      headingClassName="ops-panel-title"
      leading={<EntryTile naming={naming} size={28} />}
      status={badge && <HStack className="ops-panel-badge">{badge}</HStack>}
    />
  );
}

/** An entry's state, times and catalog facts, empty ones left out. */
function EntryFacts({
  service,
  now,
}: {
  service: OpsServiceView;
  now?: number;
}) {
  const { status } = service;
  const host = opsIsHost(service) ? opsHostFacts(service) : null;
  const budget = service.freshness_budget_s;
  const freshness = opsFreshness(service, now ?? Date.now());
  const exit = status.last_exit;
  return (
    <RecordDetails
      label="Facts"
      summary={[
        // A host's detail is its disk figure, which the Disk row says.
        [
          "Detail",
          host?.disk != null && host.disk === opsDetailDisk(status.detail)
            ? null
            : opsPlainDetail(status.detail),
        ],
        ...(host
          ? ([
              [
                "Disk",
                host.disk === null ? null : (
                  <span className="workspace-figure">{host.disk}% used</span>
                ),
              ],
              ["Awake", host.awake === null ? null : host.awake ? "Yes" : "No"],
              [
                "Uptime",
                host.uptimeS === null ? null : secondsText(host.uptimeS),
              ],
              [
                "Sampled",
                <RelativeTime key="sampled" value={host.sampledAt} now={now} />,
              ],
            ] as const)
          : ([
              [
                "Last success",
                <span key="success" className="ops-inline ops-success-fact">
                  <LastSuccess
                    service={service}
                    now={now}
                    empty="Not recorded"
                  />
                  {budget !== null &&
                    freshness.kind === "budget" &&
                    freshness.overBudget && (
                      <span className="ops-warning">
                        over its {secondsText(budget)} budget
                      </span>
                    )}
                </span>,
              ],
              [
                "Last run",
                status.last_run_at ? (
                  <LastRun key="run" service={service} now={now} />
                ) : null,
              ],
              [
                "Exit",
                exit === null ? null : (
                  <RunResult key="exit" exit={exit} labelled />
                ),
              ],
              [
                "Took",
                status.last_duration_s === null ? null : (
                  <Duration seconds={status.last_duration_s} />
                ),
              ],
              [
                "Next run",
                opsNextRun(service) ? (
                  <NextDue service={service} now={now} />
                ) : null,
              ],
            ] as const)),
      ]}
      details={[
        ["Carries", carried(service.id)],
        ["Schedule", service.schedule],
        [
          "Trigger",
          service.trigger ? (
            <TriggerText entry={service} status={status} />
          ) : null,
        ],
        [
          "Runs",
          status.runs === null ? null : (
            <Figure value={status.runs} noun={["run", "runs"]} />
          ),
        ],
        [
          "Freshness budget",
          budget === null ? "None, liveness only" : secondsText(budget),
        ],
        [
          "Host",
          <span key="host" className="ops-inline">
            <DeviceTile device={service.host} />
            {deviceName(service.host)}
          </span>,
        ],
        ["Group", sentenceCase(service.group)],
      ]}
    />
  );
}

/** The apps a sync brings in, as their tiles and names. */
function carried(id: string): React.ReactNode {
  const apps = syncedApps(id);
  if (!apps?.length) return null;
  return (
    <HStack as="span" wrap="wrap" gap={2}>
      {apps.map((app) => (
        <HStack as="span" key={app} gap={2} align="center">
          <BrandTile id={app} size={20} />
          {brandMark(app)?.label ?? sentenceCase(app)}
        </HStack>
      ))}
    </HStack>
  );
}

/** An alert's incident: the state it is or was in, when it started, when
 * it resolved, how long it lasted and what System said. */
function IncidentFacts({ alert, data }: { alert: OpsAlert; data: OpsData }) {
  const firing = alert.status === "firing";
  return (
    <DefinitionList
      label="Incident"
      items={[
        // A firing alert's state is the header's chip; a resolved one names
        // the worst state it reached.
        ["Was", firing ? null : <PastState key="was" state={alert.peak} />],
        [
          "Started",
          <AlertStart
            key="since"
            alert={alert}
            now={data.fixedNow}
            clock
            note
          />,
        ],
        [
          "Resolved",
          alert.resolvedAt ? (
            <ClockTime at={alert.resolvedAt} now={data.fixedNow} />
          ) : null,
        ],
        [
          firing ? "For" : "Lasted",
          <AlertFor
            key="lasted"
            alert={alert}
            now={data.fixedNow}
            serverNow={data.serverNow}
          />,
        ],
        ["Detail", alert.detail],
      ]}
    />
  );
}

/** Events the panel's lists may be missing (opsEventsGap), as one quiet
 * line where an empty list would otherwise read as nothing happened. */
function EventsGap({ text }: { text: string }) {
  return (
    <p className="ops-inline ops-panel-empty ops-panel-gap">
      <WarningCircleIcon
        weight="regular"
        aria-hidden="true"
        className="ops-inline-glyph"
      />
      {text}
    </p>
  );
}

/** A job's recent runs from System's run events. A job that runs more often
 * than every 15 minutes has none recorded, so it says how often it runs.
 * When the events are not whole, the list says so, and never reads "No runs
 * recorded" for runs it could not read. */
function RunHistory({
  service,
  data,
  gap,
}: {
  service: OpsServiceView;
  data: OpsData;
  gap: string | null;
}) {
  const runs = useMemo(
    () => opsRunHistory(data.events?.runs ?? [], service.id, PANEL_ROWS),
    [data.events, service.id],
  );
  const now = data.fixedNow;
  const interval = service.status.interval_s;
  return (
    <FactSection title="Runs">
      {!opsRecordsRuns(service.status) && interval !== null ? (
        <p className="ops-inline ops-panel-empty">
          <RepeatIcon
            weight="regular"
            aria-hidden="true"
            className="ops-inline-glyph"
          />
          {sentenceCase(`runs ${opsCadenceText(interval)}`)}
        </p>
      ) : runs.length ? (
        <>
          {gap && <EventsGap text={gap} />}
          <HistoryList
            label={`${service.name} runs`}
            items={runs.map((run) => ({
              key: run.key,
              at: <ClockTime at={run.at} now={now} />,
              value: (
                <>
                  <RunResult
                    exit={run.exit}
                    trigger={service.trigger}
                    labelled
                  />
                  {run.runs > 1 && (
                    <span className="ops-muted workspace-figure">
                      {run.runs} runs
                    </span>
                  )}
                </>
              ),
              end: <Duration ms={run.ms} />,
            }))}
          />
        </>
      ) : gap ? (
        <EventsGap text={gap} />
      ) : (
        <p className="ops-muted ops-panel-empty">No runs recorded</p>
      )}
    </FactSection>
  );
}

/** Changes of state, newest first: the time, the two states, the detail. */
export function ChangeList({
  events,
  now,
  label,
}: {
  events: readonly OpsTransitionEvent[];
  now?: number;
  label: string;
}) {
  return (
    <HistoryList
      label={`${label} changes`}
      items={events.map((event) => ({
        key: event.seq,
        at: <ClockTime at={event.at} now={now} />,
        value: <StateTransition domain="ops" from={event.from} to={event.to} />,
        detail: event.detail && (
          <DetailText>{opsPlainDetail(event.detail)}</DetailText>
        ),
      }))}
    />
  );
}
