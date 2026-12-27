import React from "react";
import type { DirectPublicationStatus } from "../../lib/editorial-publication-status";
import type { SaveState } from "../../lib/home-autosave";
import { publicationStage } from "../../lib/publication-tracker";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { StatusDot } from "@astryxdesign/core/StatusDot";

export type SaveStatusState =
  | "unsaved"
  | "saving"
  | "save-failed"
  | "conflict"
  | "deleted"
  | "publishing"
  | "publish-failed"
  | "draft"
  | "hidden"
  | "edited"
  | "live";

const states = {
  unsaved: { label: "Saving…", variant: "neutral" },
  saving: { label: "Saving…", variant: "neutral" },
  "save-failed": { label: "Not saved", variant: "error" },
  conflict: { label: "Pick a version", variant: "warning" },
  deleted: { label: "Deleted", variant: "neutral" },
  publishing: { label: "Publishing…", variant: "neutral" },
  "publish-failed": { label: "Didn’t publish", variant: "error" },
  draft: { label: "Draft", variant: "neutral" },
  hidden: { label: "Off the site", variant: "neutral" },
  edited: { label: "Unpublished edits", variant: "warning" },
  live: { label: "Live", variant: "success" },
} as const;

/** The one thing to know about a record right now. Trouble comes first, then
 * what is still happening, then where the text is: every state after "saving"
 * means the text on screen is saved. */
export function recordStatus(
  state: SaveState,
  {
    deleted = false,
    buffered = false,
    publication = null,
    site,
  }: {
    deleted?: boolean;
    /** A field holds typing it has not handed over yet. */
    buffered?: boolean;
    publication?: DirectPublicationStatus | null;
    /** What the website shows for this record. `current` is this very text. */
    site: "never" | "hidden" | "older" | "current";
  },
): SaveStatusState {
  if (deleted) return "deleted";
  if (state.status === "conflict") return "conflict";
  if (state.saveFailed) return "save-failed";
  if (buffered || state.status === "unsaved") return "unsaved";
  if (state.status === "saving") return "saving";
  if (publicationStage(publication) === "publishing")
    return publication?.blocked ? "publish-failed" : "publishing";
  if (site === "never") return "draft";
  if (site === "hidden") return "hidden";
  return site === "older" ? "edited" : "live";
}

export function SaveStatus({ state }: { state: SaveStatusState }) {
  const { label, variant } = states[state];
  return (
    <HStack
      role="status"
      aria-label="Status"
      aria-live="polite"
      aria-atomic="true"
      className="editor-save-status"
      gap={1}
      vAlign="center"
      data-save-state={state}
    >
      <StatusDot
        variant={variant}
        label={label}
        aria-hidden="true"
        isPulsing={["unsaved", "saving", "publishing"].includes(state)}
      />
      <Text type="supporting" color="secondary" className="editor-save-label">
        {label}
      </Text>
    </HStack>
  );
}
