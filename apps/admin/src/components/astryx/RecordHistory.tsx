import React, { useMemo, useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import type { EditorialRecord } from "@anipotts/content/editorial/record";
import type { Draft } from "../../editorial/draft-store";
import { editSessions, type EditSession } from "../../lib/edit-history";
import { fold } from "../../lib/fold";
import { HistoryList, RelativeTime, StateNotice } from "../workspace/Workspace";
import { AdminSkeleton, RecoveryBanner } from "./AdminFeedback";
import { WhatChanged } from "./WhatChanged";
import { Button } from "./WritingControls";

function summary({ changes, isFirst }: EditSession) {
  if (isFirst) return "Started";
  if (!changes?.length) return "Saved";
  const [first, second, ...rest] = changes.map((change) => change.label);
  return [first, second, rest.length ? `${rest.length} more` : undefined]
    .filter(Boolean)
    .join(", ");
}

/** Every sitting of writing, newest first: when, what was edited, and one
 * button that brings that version back. */
export function RecordHistory({
  record,
  history,
  hasOlder,
  currentSource,
  liveSource,
  isLoading,
  hasFailed,
  isDisabled,
  onRestore,
  onOlder,
  onRetry,
}: {
  record: EditorialRecord;
  history: readonly Draft[];
  hasOlder: boolean;
  currentSource: string;
  /** What readers see now; undefined when nothing is on the website. */
  liveSource?: string;
  isLoading: boolean;
  hasFailed: boolean;
  isDisabled: boolean;
  onRestore: (draft: Draft) => void;
  onOlder: () => void;
  onRetry: () => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const sessions = useMemo(
    () => editSessions(record, history, hasOlder),
    [record.kind, record.id, history, hasOlder],
  );
  return (
    <VStack gap={1} className="record-history">
      {hasFailed && (
        <RecoveryBanner title="Couldn’t load history" onRetry={onRetry} />
      )}
      {isLoading && !history.length && <AdminSkeleton kind="history" />}
      {sessions.length > 0 && (
        <HistoryList
          label="Earlier versions"
          items={sessions.map((session) => {
            const { latest, changes } = session;
            const { revision, source } = latest;
            const expandable = Boolean(changes?.length);
            const note =
              source === currentSource
                ? "This is what you have now"
                : source === liveSource
                  ? "On the website"
                  : undefined;
            return {
              key: revision,
              at: <RelativeTime value={latest.updatedAt} />,
              value: (
                <button
                  type="button"
                  className="editor-history-row"
                  aria-expanded={expandable ? open === revision : undefined}
                  disabled={!expandable}
                  onClick={({ currentTarget }) => {
                    const item = currentTarget.closest("li");
                    const isOpen =
                      currentTarget.getAttribute("aria-expanded") === "true";
                    fold(item, () => setOpen(isOpen ? null : revision), {
                      trigger: currentTarget,
                      leaving: isOpen
                        ? [
                            ...(item?.querySelectorAll<HTMLElement>(
                              ":scope > .workspace-history-expanded",
                            ) ?? []),
                          ]
                        : [],
                    });
                  }}
                >
                  {summary(session)}
                </button>
              ),
              detail: note,
              end: source !== currentSource && (
                <Button
                  label="Restore"
                  aria-label={`Restore ${summary(session)}`}
                  size="sm"
                  variant="ghost"
                  isDisabled={isDisabled}
                  onClick={() => onRestore(latest)}
                />
              ),
              expanded: open === revision && changes && (
                <WhatChanged changes={changes} />
              ),
            };
          })}
        />
      )}
      {hasOlder && (
        <Button
          label="Show older"
          variant="ghost"
          size="sm"
          isLoading={isLoading}
          onClick={onOlder}
        />
      )}
      {!isLoading && !hasFailed && history.length === 0 && (
        <StateNotice kind="empty" title="No earlier versions yet" />
      )}
    </VStack>
  );
}
