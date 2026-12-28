import React from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { dataRecordsHref } from "../../lib/data-routes";
import { useLiveText } from "../../lib/live-clock";
import { deviceName } from "../../lib/naming";
import { BrandTile } from "../BrandTile";
import { SplitPanel, useSplitView } from "../astryx/SplitView";
import { countText, dueText } from "../workspace/format";
import {
  DefinitionList,
  EasternClock,
  InfoList,
  type InfoItem,
  LoadingFacts,
  LoadingMeta,
  RecordHeader,
  RelativeTime,
  copyItem,
} from "../workspace/Workspace";
import { CONNECTOR_GLYPHS, SourceStateMark, STATES } from "./source-marks";
import { intervalText, spanText, type SourceRow } from "./sources-model";

/** When the next sync is due, live. The page judged lateness when it read the
 * source, so a time that passes while it is open is only due. */
function NextSync({ at, late }: { at: number; late: boolean }) {
  return (
    <>
      {useLiveText((now) => {
        const { text, overdue } = dueText(at, now);
        return overdue && !late ? "due now" : text;
      }, Date.now())}
    </>
  );
}

function syncFacts(row: SourceRow): InfoItem[] {
  const { source, lastSync, state } = row;
  if (!source) return [];
  const interval = state === "imported" ? null : source.intervalSeconds;
  const at = Date.parse(lastSync ?? "");
  const brought = source.lastSyncAt ? source.lastSyncRecords : null;
  return [
    [
      "Last sync",
      lastSync && (
        <span key="last">
          <RelativeTime value={lastSync} label="Last sync" />
          {brought !== null && (
            <Text color="secondary">
              {brought
                ? `, ${countText(brought, ["record", "records"])}`
                : ", nothing new"}
            </Text>
          )}
        </span>
      ),
    ],
    [
      "Next sync",
      interval && Number.isFinite(at) && (
        <NextSync
          key="next"
          at={at + interval * 1000}
          late={state === "stale" || state === "stopped"}
        />
      ),
    ],
    ["Schedule", state === "imported" ? null : intervalText(source)],
  ];
}

/** How a source syncs, where it runs and its ids. */
function SourceInfo({ row }: { row: SourceRow }) {
  return (
    <InfoList
      groups={[
        [
          ...syncFacts(row),
          [
            "Device",
            row.device && (
              <HStack as="span" gap={2} vAlign="center" className="data-inline">
                <BrandTile id={row.device} kind="device" size={20} />
                <span className="data-inline-text">
                  {deviceName(row.device)}
                </span>
              </HStack>
            ),
          ],
        ],
        [
          copyItem("Source ID", row.source?.id),
          copyItem("Job", row.source?.job),
        ],
      ]}
    />
  );
}

/** One source: its state and last sync under its name, what it holds, and the
 * way to its records. How it syncs is behind the Details button. */
export function SourcePanel({
  row,
  loading,
  family,
  onClose,
  panelRef,
  id,
}: {
  /** Null while the list loads, or when no source has the URL's id. */
  row: SourceRow | null;
  loading: boolean;
  /** The family an account sits under. */
  family?: string;
  onClose: () => void;
  panelRef?: React.Ref<HTMLElement>;
  id?: string;
}) {
  const split = useSplitView();
  const title = !row
    ? "Source"
    : family && !row.name.startsWith(family)
      ? `${family} ${row.name}`
      : row.name;
  const Glyph = row && CONNECTOR_GLYPHS[row.connector];
  const hint = row && STATES[row.state].hint;
  return (
    <SplitPanel
      id={id}
      ref={panelRef}
      tabIndex={-1}
      aria-label={`${title} details`}
      className="data-record"
      data-split={split ? "true" : "false"}
      onClose={onClose}
      closeLabel="Close source"
      backLabel="Back to sources"
      barEnd={<EasternClock />}
      details={row?.source ? <SourceInfo row={row} /> : null}
      header={
        <RecordHeader
          title={title}
          level={split ? 2 : 1}
          leading={
            row &&
            (row.tile ? (
              <BrandTile id={row.tile.id} kind={row.tile.kind} size={36} />
            ) : (
              Glyph && (
                <span className="data-record-glyph">
                  <Glyph weight="regular" aria-hidden="true" />
                </span>
              )
            ))
          }
          headingClassName="data-record-title"
          subline={
            row?.source ? (
              <>
                <SourceStateMark state={row.state} />
                {row.lastSync && row.state !== "imported" && (
                  <span>
                    Synced{" "}
                    <RelativeTime value={row.lastSync} label="Last sync" />
                  </span>
                )}
              </>
            ) : (
              loading && <LoadingMeta />
            )
          }
        />
      }
    >
      {!row?.source ? (
        loading ? (
          <LoadingFacts label="source" rows={8} />
        ) : (
          <Text color="secondary">Source not found</Text>
        )
      ) : (
        <VStack gap={5}>
          {hint && <Text color="secondary">{hint}</Text>}
          <DefinitionList
            label="What it holds"
            items={[
              [
                "Records",
                row.group === "discovered"
                  ? null
                  : (row.records?.toLocaleString("en-US") ?? "Unknown"),
              ],
              [
                "Revisions",
                row.revisions !== null && row.revisions > (row.records ?? 0)
                  ? row.revisions.toLocaleString("en-US")
                  : null,
              ],
              [
                "Found",
                row.discovered
                  ? `${countText(row.discovered, ["item", "items"])} not brought in yet`
                  : null,
              ],
              ["Covers", spanText(row)],
              [
                "Newest record",
                row.newest && <RelativeTime key="newest" value={row.newest} />,
              ],
            ]}
          />
          {row.sourceId && row.records !== 0 && (
            <HStack>
              <Button
                label="Show its records"
                size="sm"
                variant="secondary"
                href={dataRecordsHref({ source: row.sourceId })}
              />
            </HStack>
          )}
        </VStack>
      )}
    </SplitPanel>
  );
}
