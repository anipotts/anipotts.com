import React, { useMemo } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { brandMark } from "@anipotts/brand/marks";
import type { DataResult } from "../../data/personal-context";
import {
  historyEntries,
  readableBlocks,
  recordDetails,
  summaryBlocks,
  type Detail,
  type SummaryBlock,
  type Technical,
} from "../../lib/data-record";
import { useHidePrivate } from "../../lib/hide-private";
import { deviceName, hostDevice } from "../../lib/naming";
import { useNamedSource } from "./source-catalog";
import { BrandTile } from "../BrandTile";
import { SplitPanel, useSplitView } from "../astryx/SplitView";
import { ADMIN_TIME_ZONE, clockText, durationText } from "../workspace/format";
import {
  FactSection,
  HistoryList,
  CopyValue,
  DefinitionList,
  RecordDetails,
  EasternClock,
  InlineNotice,
  LoadingSkeleton,
  RelativeTime,
  StateBadge,
  TechnicalSection,
  TierMark,
  ValueChips,
  Withheld,
  WithheldText,
} from "../workspace/Workspace";
import { RecordHeader } from "../workspace/Workspace";
import {
  effectiveDate,
  coverRecord,
  recordMark,
  type DataRecord,
  type RecordMark,
} from "./data-model";
import type { DataReader } from "../../lib/data-read-session";
import { ConversationView } from "./ConversationView";
import { ReadNotice } from "./DataNotices";

type Failure = Exclude<DataResult, { state: "ready" }>;

// These fields qualify how a record may be read. Keep them visible even when
// optional descriptive attributes are collapsed.
const READING_CONTEXT = new Set([
  "authority",
  "current_as_of_authority",
  "day_state",
  "temporal_status",
  "temporal_warnings",
  "source_modified_at",
  "current_as_of",
  "current_as_of_status",
  "omitted_fields",
  "vitals",
]);
const isReadingContext = (detail: Detail) =>
  READING_CONTEXT.has(detail.key.split(".").at(-1)!);

const ABSOLUTE = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: ADMIN_TIME_ZONE,
});

/** A time as a detail: the clock time on the timeline's pattern, with the
 * relative time muted beside it. */
function Observed({ value }: { value: string | null }) {
  const ms = Date.parse(value ?? "");
  if (!Number.isFinite(ms)) return <Text color="secondary">Not recorded</Text>;
  return (
    <span className="data-record-when">
      <Clock ms={ms} />
      <Text color="secondary">
        <RelativeTime value={value} />
      </Text>
    </span>
  );
}

/** A clock time on the timeline's pattern, in Eastern Time as every admin
 * time reads, with the absolute time on hover. */
function Clock({ ms }: { ms: number }) {
  return (
    <time
      dateTime={new Date(ms).toISOString()}
      title={`${ABSOLUTE.format(ms)} ET`}
      className="workspace-time"
    >
      {clockText(ms)}
    </time>
  );
}

/** A tile and its name, inline. */
function Tile({
  id,
  kind,
  text,
  title,
}: {
  id: string | null;
  kind?: Parameters<typeof BrandTile>[0]["kind"];
  text: string;
  title?: string;
}) {
  return (
    <HStack as="span" gap={2} vAlign="center" className="data-inline">
      <BrandTile id={id} kind={kind} size={20} />
      <span className="data-inline-text" title={title}>
        {text}
      </span>
    </HStack>
  );
}

/** Values as chips, written as they are. */
function Chips({ items, label }: { items: string[]; label: string }) {
  return (
    <ul className="workspace-chips" aria-label={label}>
      {items.map((item, index) => (
        <li key={`${index}:${item}`} className="workspace-chip" title={item}>
          <span className="workspace-chip-value">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function DetailNode({ detail }: { detail: Detail }) {
  const { value } = detail;
  switch (value.type) {
    case "text":
      return <>{value.text}</>;
    case "figure":
      return <span className="workspace-figure">{value.text}</span>;
    case "time":
      return <Clock ms={value.ms} />;
    case "duration":
      return <span className="workspace-figure">{durationText(value.ms)}</span>;
    case "chips":
      return (
        <ValueChips
          value={value.value}
          field={value.field}
          raw={value.raw}
          label={detail.label}
        />
      );
    case "list":
      return <Chips items={value.items} label={detail.label} />;
    case "device": {
      const tile = hostDevice(value.host);
      return tile ? (
        <Tile id={tile.id} kind="device" text={deviceName(value.host)} />
      ) : (
        <>{value.host}</>
      );
    }
    case "app":
      return (
        <Tile id={value.id} text={brandMark(value.id)?.label ?? value.text} />
      );
  }
}

function technicalItem(entry: Technical) {
  const { value } = entry;
  if (value.type === "copy")
    return { label: entry.label, value: value.value, display: value.display };
  if (value.type === "text")
    return {
      label: entry.label,
      node: <span className="data-record-plain">{value.text}</span>,
    };
  return {
    label: entry.label,
    node: <ValueChips value={value.value} field={value.field} />,
  };
}

/** The body as people read it: paragraphs keep their line breaks, lists are
 * lists with their counts set apart, and label pairs line up. */
function Summary({ blocks }: { blocks: SummaryBlock[] }) {
  if (!blocks.length) return null;
  return (
    <div className="data-record-summary">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "paragraph":
            return (
              <p key={index} className="data-record-text">
                {block.lines.map((line, at) => (
                  <React.Fragment key={at}>
                    {at > 0 && <br />}
                    {line}
                  </React.Fragment>
                ))}
              </p>
            );
          case "heading":
            return (
              <p key={index} className="data-record-subhead">
                {block.text}
              </p>
            );
          case "fields":
            return (
              <DefinitionList
                key={index}
                items={block.items.map((item) => [item.label, item.value])}
              />
            );
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <div key={index} className="data-record-list-block">
                {block.title && (
                  <p className="data-record-subhead">{block.title}</p>
                )}
                <List
                  className="data-record-list"
                  data-figures={
                    block.items.some((item) => item.figure) ? "" : undefined
                  }
                >
                  {block.items.map((item, at) => (
                    <li key={at}>
                      <span className="data-record-item">{item.text}</span>
                      {item.figure && (
                        <span className="workspace-figure">{item.figure}</span>
                      )}
                    </li>
                  ))}
                </List>
              </div>
            );
          }
        }
      })}
    </div>
  );
}

/** Where a record came from, as facts: the source, the device, its date and
 * who may read it. Its state is the panel title's chip. */
function useOriginFacts(record: DataRecord, mark: RecordMark) {
  const source = useNamedSource(record.source, record.host);
  const tile = mark.tile ?? source?.tile ?? null;
  const occurred = effectiveDate(record.occurredAt, record.datePrecision);
  return [
    [
      "Source",
      source && (
        <HStack
          as="span"
          key="source"
          gap={2}
          vAlign="center"
          className="data-inline"
        >
          {tile ? (
            <BrandTile id={tile.id} kind={tile.kind} size={20} />
          ) : (
            <mark.glyph weight="regular" aria-hidden="true" />
          )}
          <span className="data-inline-text" title={source.tooltip}>
            {source.name}
          </span>
        </HStack>
      ),
    ],
    [
      "Device",
      mark.device && record.host && (
        <HStack
          as="span"
          key="device"
          gap={2}
          vAlign="center"
          className="data-inline"
        >
          <BrandTile id={mark.device.id} kind="device" size={20} />
          <span className="data-inline-text" title={record.host}>
            {deviceName(record.host)}
          </span>
        </HStack>
      ),
    ],
    ["Date", occurred],
    ["Access", record.tier && <TierMark key="tier" named tier={record.tier} />],
  ] as const;
}

/** The record's tile before its title, as an alert's or a job's is. */
function PanelTile({ record, mark }: { record: DataRecord; mark: RecordMark }) {
  const source = useNamedSource(record.source, record.host);
  const tile = mark.tile ?? source?.tile ?? null;
  return tile ? (
    <BrandTile id={tile.id} kind={tile.kind} size={28} />
  ) : (
    <span className="data-record-glyph">
      <mark.glyph weight="regular" aria-hidden="true" />
    </span>
  );
}

function History({ record }: { record: DataRecord }) {
  const split = useSplitView();
  const { revisions, historyLimit } = record;
  if (!revisions.length) return null;
  const capped = historyLimit !== null && revisions.length >= historyLimit;
  return (
    <FactSection
      title="History"
      level={split ? 3 : 2}
      count={capped ? `${historyLimit}+` : revisions.length}
      countTitle={
        capped
          ? `Latest ${historyLimit} revisions; older ones are kept`
          : undefined
      }
    >
      <HistoryList
        label="Revision history"
        items={historyEntries(revisions, record.revisionId, capped).map(
          (entry) => ({
            key: entry.id,
            at: <RelativeTime value={entry.at} />,
            value: (
              <>
                {entry.title}
                {entry.current && <Text color="secondary">Current</Text>}
              </>
            ),
            detail: entry.hash && (
              <CopyValue value={entry.hash} label="Source version" />
            ),
          }),
        )}
      />
    </FactSection>
  );
}

/** Which kind of thing a record is, with its glyph. */
const kindFact = (mark: RecordMark) =>
  [
    "Kind",
    <HStack
      as="span"
      key="kind"
      gap={2}
      vAlign="center"
      className="data-inline"
    >
      <mark.glyph weight="regular" aria-hidden="true" />
      <span className="data-inline-text">{mark.kindName}</span>
    </HStack>,
  ] as const;

/** The record's layout while Hide private is on: where it came from and when,
 * and the same few still lines for what it says, however much that is. */
function CoveredBody({
  record,
  mark,
}: {
  record: DataRecord;
  mark: RecordMark;
}) {
  const origin = useOriginFacts(record, mark);
  return (
    <VStack gap={5}>
      <WithheldText lines={4} />
      <RecordDetails
        summary={[
          ...origin,
          kindFact(mark),
          ["Observed", <Observed key="observed" value={record.observedAt} />],
        ]}
        details={[]}
      />
    </VStack>
  );
}

function Body({
  record,
  mark,
  busy,
  moreFailed,
  onMore,
  reader,
  onOpen,
}: {
  record: DataRecord;
  mark: RecordMark;
  busy: boolean;
  moreFailed: boolean;
  onMore: () => void;
  reader?: DataReader;
  onOpen?: (id: string) => void;
}) {
  const { conversation } = record;
  const isMessage =
    record.kind === "message" || record.kind === "message_retracted";
  const retracted =
    record.kind === "message_retracted" ||
    record.metadata?.is_retracted === true;
  const blocks = useMemo(
    () => (isMessage ? [] : readableBlocks(summaryBlocks(record.body))),
    [isMessage, record.body],
  );
  const origin = useOriginFacts(record, mark);
  const { details, technical } = useMemo(
    () => recordDetails(record.raw),
    [record.raw],
  );
  return (
    <VStack gap={5}>
      {conversation && reader ? (
        // Its own key: the details below are keyed by the record too, and two
        // siblings with one key leave the last record's on screen.
        <ConversationView
          key={`conversation:${record.id}`}
          record={record}
          conversation={conversation}
          reader={reader}
          onOpen={onOpen}
        />
      ) : isMessage ? (
        retracted ? (
          <Text as="p" color="secondary">
            This message was retracted.
          </Text>
        ) : record.body?.trim() ? (
          <Text as="p" className="data-record-message">
            {record.body}
          </Text>
        ) : (
          <Text as="p" color="secondary">
            {record.metadata?.decoder_status === "unavailable" ||
            record.metadata?.decoder_status === "not_configured"
              ? "Message text could not be decoded during capture."
              : "No message text was captured."}
          </Text>
        )
      ) : (
        <Summary blocks={blocks} />
      )}
      {!retracted && record.nextBodyOffset !== null && (
        <HStack>
          <Button
            label="Read more"
            size="sm"
            variant="secondary"
            onClick={onMore}
            isLoading={busy}
          />
        </HStack>
      )}
      {moreFailed && (
        <InlineNotice tone="warning" title="Next part unreadable" />
      )}
      <RecordDetails
        key={record.id}
        summary={[
          ...origin,
          kindFact(mark),
          ["Observed", <Observed key="observed" value={record.observedAt} />],
          ...details
            .filter(isReadingContext)
            .map(
              (detail) =>
                [
                  detail.label,
                  <DetailNode key={detail.key} detail={detail} />,
                ] as const,
            ),
        ]}
        details={details
          .filter((detail) => !isReadingContext(detail))
          .map(
            (detail) =>
              [
                detail.label,
                <DetailNode key={detail.key} detail={detail} />,
              ] as const,
          )}
      />
      <TechnicalSection items={technical.map(technicalItem)} />
      <History record={record} />
    </VStack>
  );
}

/**
 * One record, readable first: the body as prose and lists, its facts, the
 * technical fields collapsed, then the history. On its own it is the page and
 * the title is the H1; beside the list it is the right panel.
 */
export function RecordPanel({
  record: read,
  busy,
  failure,
  moreFailed = false,
  onMore,
  onRetry,
  onClose,
  panelRef,
  id,
  reader,
  onOpen,
  stale = false,
}: {
  record: DataRecord | null;
  /** Another record is being read and replaces this one when it arrives. */
  stale?: boolean;
  busy: boolean;
  failure: Failure | null;
  /** The next part of the body could not be read. */
  moreFailed?: boolean;
  onMore: () => void;
  onRetry?: () => void;
  onClose?: () => void;
  panelRef?: React.Ref<HTMLElement>;
  id?: string;
  /** Reads the conversation around a message. Without one it stands alone. */
  reader?: DataReader;
  onOpen?: (id: string) => void;
}) {
  const split = useSplitView();
  const hidePrivate = useHidePrivate();
  const covered = hidePrivate && read !== null;
  const record = useMemo(
    () => (covered ? coverRecord(read) : read),
    [covered, read],
  );
  const mark = useMemo(() => (record ? recordMark(record) : null), [record]);
  const title = mark?.name ?? "Record";
  return (
    <SplitPanel
      id={id}
      ref={panelRef}
      tabIndex={-1}
      aria-label={`${title} details`}
      aria-busy={stale || undefined}
      className="data-record"
      data-split={split ? "true" : "false"}
      onClose={onClose}
      closeLabel="Close record"
      backLabel="Back to records"
      // On its own the record is the page, so its first line ends with the
      // live Eastern clock, as every workspace page's title line does.
      barEnd={<EasternClock />}
      header={
        <RecordHeader
          title={title}
          titleContent={
            covered ? <Withheld size="title" label={title} /> : title
          }
          level={split ? 2 : 1}
          leading={mark && <PanelTile record={record!} mark={mark} />}
          titleClassName="data-record-heading"
          headingClassName="data-record-title"
          status={
            record && <StateBadge domain="record" state={record.status} />
          }
        />
      }
    >
      {!record || !mark ? (
        failure ? (
          <ReadNotice result={failure} onRetry={onRetry}>
            <LoadingSkeleton label="record" rows={3} columns={2} />
          </ReadNotice>
        ) : (
          busy && <LoadingSkeleton label="record" rows={3} columns={2} />
        )
      ) : covered ? (
        <CoveredBody record={record} mark={mark} />
      ) : (
        <Body
          record={record}
          mark={mark}
          busy={busy}
          moreFailed={moreFailed}
          onMore={onMore}
          reader={reader}
          onOpen={onOpen}
        />
      )}
    </SplitPanel>
  );
}
