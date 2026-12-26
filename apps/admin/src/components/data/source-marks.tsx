import React from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import {
  AddressBookIcon,
  ArchiveIcon,
  BrowserIcon,
  CalendarBlankIcon,
  ChatCircleTextIcon,
  ChatsCircleIcon,
  CircleDashedIcon,
  CircleHalfIcon,
  ClockCounterClockwiseIcon,
  CodeIcon,
  DatabaseIcon,
  EnvelopeSimpleIcon,
  HeartbeatIcon,
  HourglassSimpleIcon,
  ImagesSquareIcon,
  MoonIcon,
  NotePencilIcon,
  PauseIcon,
  ProhibitIcon,
  WarningCircleIcon,
  WarningIcon,
  type Icon,
} from "@phosphor-icons/react";
import { StateBadge, type Tone } from "../workspace/Workspace";
import type { SourceRow, SourceState } from "./sources-model";

/** A connector's glyph, for a family whose accounts are different apps. */
export const CONNECTOR_GLYPHS: Record<SourceRow["connector"], Icon> = {
  browsing: BrowserIcon,
  messages: ChatCircleTextIcon,
  contacts: AddressBookIcon,
  mail: EnvelopeSimpleIcon,
  calendar: CalendarBlankIcon,
  notes: NotePencilIcon,
  media: ImagesSquareIcon,
  agent_transcripts: ChatsCircleIcon,
  code: CodeIcon,
  health: HeartbeatIcon,
  legacy_vaults: ArchiveIcon,
  other: DatabaseIcon,
};

/** Each state's name and mark. An ordinary state is a quiet dot and its
 * name; one worth a look is a chip. */
export const STATES: Record<
  SourceState,
  { label: string; tone: Tone; quiet?: true; icon?: Icon; hint?: string }
> = {
  live: { label: "Up to date", tone: "positive", quiet: true },
  // Written to by a person or an agent when there is something to add.
  manual: { label: "On demand", tone: "neutral", quiet: true },
  connected: { label: "Connected", tone: "neutral", quiet: true },
  imported: { label: "Imported", tone: "neutral", quiet: true },
  unreported: { label: "Not reported", tone: "neutral", quiet: true },
  discovered: { label: "Not connected", tone: "neutral", quiet: true },
  // A source System does not call current under a job, a named job that
  // cannot be joined, or a status admin cannot read: neither Live nor a
  // problem.
  unjudged: { label: "Unjudged", tone: "neutral", icon: CircleDashedIcon },
  stale: {
    label: "Behind",
    tone: "warning",
    icon: ClockCounterClockwiseIcon,
    hint: "It has missed its last few syncs",
  },
  stopped: {
    label: "Stopped",
    tone: "critical",
    icon: WarningCircleIcon,
    hint: "It has not synced in days",
  },
  degraded: { label: "Degraded", tone: "warning", icon: WarningIcon },
  asleep: { label: "Asleep", tone: "rest", icon: MoonIcon },
  failed: { label: "Failed", tone: "critical", icon: WarningCircleIcon },
  unavailable: { label: "Unavailable", tone: "neutral", icon: ProhibitIcon },
  paused: { label: "Paused", tone: "rest", icon: PauseIcon },
  // System's own meanings (personal_context INTERFACE.md) as tooltips.
  pending: {
    label: "Pending",
    tone: "neutral",
    icon: HourglassSimpleIcon,
    hint: "A sync started and has not reported back",
  },
  partial: {
    label: "Partial",
    tone: "neutral",
    icon: CircleHalfIcon,
    hint: "Its records are here, but the last sync did not finish or never reported how it went",
  },
  excluded: { label: "Excluded", tone: "neutral", icon: ProhibitIcon },
};

const DOTS: Record<
  Tone,
  "success" | "neutral" | "accent" | "warning" | "error"
> = {
  positive: "success",
  neutral: "neutral",
  calm: "neutral",
  rest: "accent",
  warning: "warning",
  critical: "error",
};

/** A source's state, always in words. */
export function SourceStateMark({ state }: { state: SourceState }) {
  const badge = STATES[state];
  if (badge.quiet) {
    return (
      <HStack
        gap={2}
        vAlign="center"
        className="sources-state"
        data-tone={badge.tone}
      >
        <StatusDot
          variant={DOTS[badge.tone]}
          label={badge.label}
          aria-hidden="true"
        />
        {badge.label}
      </HStack>
    );
  }
  const Glyph = badge.icon ?? WarningCircleIcon;
  const chip = (
    <StateBadge
      tone={badge.tone}
      label={badge.label}
      icon={
        <Glyph
          weight="regular"
          aria-hidden="true"
          className="workspace-state-mark"
          data-tone={badge.tone}
        />
      }
    />
  );
  return badge.hint ? (
    <span className="sources-state-hint" title={badge.hint}>
      {chip}
    </span>
  ) : (
    chip
  );
}
