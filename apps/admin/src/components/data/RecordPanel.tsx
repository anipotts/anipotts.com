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
  InfoList,
  type InfoItem,
  LoadingMeta,
  EasternClock,
  InlineNotice,
  LoadingFacts,
  RelativeTime,
  StateBadge,
  copyItem,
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

// These fields qualify how a record may be read. They stay in the panel, under
// what they qualify, while every other fact is behind the Details button.
const READING_CONTEXT = new Set([
  "authority",
  "current_as_of_authority",
  "day_state",
  "temporal_status",
  "temporal_warnings",
  "current_as_of",
  "current_as_of_status",
  "omitted_fields",
  "vitals",
]);
const isReadingContext = (detail: Detail) => {
  const key = detail.key.split(".").at(-1)!;
  // A whole day is the normal state, not a caveat.
  if (key === "day_state" && detail.value.type === "text")
    return detail.value.text.toLowerCase() !== "complete";
  return READING_CONTEXT.has(key);
};

const ABSOLUTE = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: ADMIN_TIME_ZONE,
});

/** When System saved the record. */
function Saved({ value }: { value: string | null }) {
  const ms = Date.parse(value ?? "");
  if (!Number.isFinite(ms)) return <Text color="secondary">Not recorded</Text>;
  return <Clock ms={ms} />;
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

/** An id or hash as a copy value, anything else as it reads. */
function technicalItem({ label, value }: Technical): InfoItem {
  if (value.type === "copy") return copyItem(label, value.value, value.display);
  if (value.type === "text") return [label, value.text];
  return [label, <ValueChips value={value.value} field={value.field} />];
}

const detailItem = (detail: Detail): InfoItem => [
  detail.label,
  <DetailNode detail={detail} />,
];

const isMessage = (record: DataRecord) =>
  record.kind === "message" || record.kind === "message_retracted";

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

/** The record's tile before its title, as an alert's or a job's is. */
function PanelTile({ record, mark }: { record: DataRecord; mark: RecordMark }) {
  const source = useNamedSource(record.source, record.host);
  const tile = mark.tile ?? source?.tile ?? null;
  return tile ? (
    <BrandTile id={tile.id} kind={tile.kind} size={36} />
  ) : (
    <span className="data-record-glyph">
      <mark.glyph weight="regular" aria-hidden="true" />
    </span>
  );
}

/** A record's earlier versions, when it has any. Its only version is a row
 * among the ids. */
function History({ record }: { record: DataRecord }) {
  const { revisions, historyLimit } = record;
  if (revisions.length < 2) return null;
  const capped = historyLimit !== null && revisions.length >= historyLimit;
  return (
    <FactSection
      title="History"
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

/** Everything known about a record besides what it says: where it came from
 * and when, what kind of thing it is, then its ids and earlier versions. */
export function RecordInfo({ record }: { record: DataRecord }) {
  const mark = useMemo(() => recordMark(record), [record]);
  const source = useNamedSource(record.source, record.host);
  const tile = mark.tile ?? source?.tile ?? null;
  const { details, technical } = useMemo(
    () => recordDetails(record.raw),
    [record.raw],
  );
  const modified = details.find(({ key }) => key === "source_modified_at");
  return (
    <InfoList
      groups={[
        [
          [
            "Source",
            source && (
              <HStack as="span" gap={2} vAlign="center" className="data-inline">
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
              <Tile
                id={mark.device.id}
                kind="device"
                text={deviceName(record.host)}
                title={record.host}
              />
            ),
          ],
          [
            isMessage(record) ? "Sent" : "Date",
            effectiveDate(record.occurredAt, record.datePrecision),
          ],
          ["Saved", <Saved value={record.observedAt} />],
          ["Modified", modified && <DetailNode detail={modified} />],
          ["Access", record.tier && <TierMark named tier={record.tier} />],
        ],
        [
          [
            "Kind",
            <HStack as="span" gap={2} vAlign="center" className="data-inline">
              <mark.glyph weight="regular" aria-hidden="true" />
              <span className="data-inline-text">{mark.kindName}</span>
            </HStack>,
          ],
          ...details
            .filter(
              (detail) => detail !== modified && !isReadingContext(detail),
            )
            .map(detailItem),
        ],
        technical
          // Each version in the history carries its own.
          .filter(
            ({ key }) =>
              key !== "source_version" || record.revisions.length < 2,
          )
          .map(technicalItem),
      ]}
    >
      <History record={record} />
    </InfoList>
  );
}

/** When it happened and who may read it, under the record's name. */
function Subline({ record }: { record: DataRecord }) {
  const occurred = effectiveDate(record.occurredAt, record.datePrecision);
  return (
    <>
      {occurred ? (
        <span>{occurred}</span>
      ) : (
        record.observedAt && (
          <span>
            Saved <Saved value={record.observedAt} />
          </span>
        )
      )}
      {record.tier && <TierMark named tier={record.tier} />}
    </>
  );
}

function Body({
  record,
  busy,
  moreFailed,
  onMore,
  reader,
  onOpen,
}: {
  record: DataRecord;
  busy: boolean;
  moreFailed: boolean;
  onMore: () => void;
  reader?: DataReader;
  onOpen?: (id: string) => void;
}) {
  const { conversation } = record;
  const message = isMessage(record);
  const retracted =
    record.kind === "message_retracted" ||
    record.metadata?.is_retracted === true;
  const blocks = useMemo(
    () => (message ? [] : readableBlocks(summaryBlocks(record.body))),
    [message, record.body],
  );
  const caveats = useMemo(
    () => recordDetails(record.raw).details.filter(isReadingContext),
    [record.raw],
  );
  return (
    <VStack gap={5}>
      {conversation && reader ? (
        // Its own key: the caveats below are keyed by the record too, and two
        // siblings with one key leave the last record's on screen.
        <ConversationView
          key={`conversation:${record.id}`}
          record={record}
          conversation={conversation}
          reader={reader}
          onOpen={onOpen}
        />
      ) : message ? (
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
      <DefinitionList
        key={record.id}
        label="How to read it"
        items={caveats.map(detailItem)}
      />
    </VStack>
  );
}

/**
 * One record: what it says, with its date and access under its name and every
 * other fact, id and earlier version behind the Details button. On its own it is the page and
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
  onClose: () => void;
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
      details={record && <RecordInfo key={record.id} record={record} />}
      header={
        <RecordHeader
          title={title}
          titleContent={
            covered ? <Withheld size="title" label={title} /> : title
          }
          level={split ? 2 : 1}
          leading={mark && <PanelTile record={record!} mark={mark} />}
          headingClassName="data-record-title"
          subline={
            record ? <Subline record={record} /> : busy && <LoadingMeta />
          }
          status={
            record && <StateBadge domain="record" state={record.status} />
          }
        />
      }
    >
      {!record || !mark ? (
        failure ? (
          <ReadNotice result={failure} onRetry={onRetry}>
            <LoadingFacts label="record" rows={6} />
          </ReadNotice>
        ) : (
          busy && <LoadingFacts label="record" rows={6} />
        )
      ) : covered ? (
        <WithheldText lines={4} />
      ) : (
        <Body
          record={record}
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
