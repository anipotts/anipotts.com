/** Every state badge, from one table of labels and tones. */
import React, { type ReactNode } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Token } from "@astryxdesign/core/Token";
import {
  type Icon,
  ClockCounterClockwiseIcon,
  MoonIcon,
  CircleDashedIcon,
  ArrowRightIcon,
  GlobeSimpleIcon,
  ShieldIcon,
  LockSimpleIcon,
} from "@phosphor-icons/react";
import { sentenceCase } from "../../lib/sentence-case";
import { useOpenAIUI } from "./AdminUI";
import { Badge as OpenAIBadge } from "@openai/apps-sdk-ui/components/Badge";

/** `rest` is a host that sleeps on purpose: blue, so it reads apart from
 * healthy green and from an unknown's neutral. */
export type Tone =
  "positive" | "neutral" | "warning" | "critical" | "calm" | "rest";

const TONES: Record<
  Tone,
  {
    color: "green" | "orange" | "red" | "blue" | "default";
    dot: "success" | "warning" | "error" | "accent" | "neutral";
  }
> = {
  positive: { color: "green", dot: "success" },
  neutral: { color: "default", dot: "neutral" },
  warning: { color: "orange", dot: "warning" },
  critical: { color: "red", dot: "error" },
  calm: { color: "default", dot: "neutral" },
  rest: { color: "blue", dot: "accent" },
};

type Badge = {
  label: string;
  tone: Tone;
  /** The state a record is normally in. It gets no chip, only its name for
   * assistive technology, so a chip always means an exception. */
  isDefault?: true;
  icon?: Icon;
};

/** Every workspace state, once. Unlisted states read as neutral exceptions. */
const BADGES = {
  content: {
    published: { label: "Published", tone: "positive", isDefault: true },
    listed: { label: "Listed", tone: "positive", isDefault: true },
    featured: { label: "Featured", tone: "positive" },
    scheduled: { label: "Scheduled", tone: "neutral" },
    draft: { label: "Draft", tone: "neutral" },
    hidden: { label: "Hidden from site", tone: "neutral" },
  },
  ops: {
    ok: { label: "OK", tone: "positive", isDefault: true },
    degraded: { label: "Degraded", tone: "warning" },
    failing: { label: "Failing", tone: "critical" },
    stale: {
      label: "Stale",
      tone: "warning",
      icon: ClockCounterClockwiseIcon,
    },
    // Asleep and unknown each have their own glyph and colour, so neither
    // reads as OK or as the other.
    asleep: { label: "Asleep", tone: "rest", icon: MoonIcon },
    unknown: { label: "Unknown", tone: "neutral", icon: CircleDashedIcon },
  },
  record: {
    observed: { label: "Observed", tone: "neutral", isDefault: true },
    confirmed: { label: "Confirmed", tone: "positive" },
    superseded: { label: "Superseded", tone: "calm" },
    provisional: { label: "Provisional", tone: "neutral" },
    conflict: { label: "Conflict", tone: "warning" },
  },
  freshness: {
    fresh: { label: "Fresh", tone: "positive", isDefault: true },
    stale: {
      label: "Stale",
      tone: "warning",
      icon: ClockCounterClockwiseIcon,
    },
    // No freshness budget: liveness only, so freshness cannot be judged.
    unknown: { label: "Unknown", tone: "neutral", icon: CircleDashedIcon },
  },
  alert: {
    firing: { label: "Open", tone: "critical" },
    resolved: { label: "Resolved", tone: "neutral" },
  },
} satisfies Record<string, Record<string, Badge>>;

export type BadgeDomain = keyof typeof BADGES;

/** A state's label, tone and whether it is the default, from one table. */
export function badgeFor(domain: BadgeDomain, state: string): Badge {
  return (
    (BADGES[domain] as Record<string, Badge>)[state] ?? {
      label: sentenceCase(state || "unknown"),
      tone: "neutral",
    }
  );
}

/** A state's chip: its label always as text, its glyph or dot for colour.
 * The mark carries the tone (`data-tone`), since the chip takes no data
 * attributes of its own. */
function Chip({ badge, icon }: { badge: Badge; icon?: ReactNode }) {
  const openai = useOpenAIUI();
  const tones = {
    neutral: "secondary",
    positive: "success",
    warning: "warning",
    critical: "danger",
    calm: "info",
    rest: "info",
  } as const;
  if (openai)
    return (
      <OpenAIBadge
        color={tones[badge.tone as keyof typeof tones] ?? "secondary"}
        size="md"
      >
        {icon}
        {badge.label}
      </OpenAIBadge>
    );
  const { color, dot } = TONES[badge.tone];
  const Glyph = badge.icon;
  return (
    <Token
      size="sm"
      color={color}
      label={badge.label}
      className="workspace-state"
      icon={
        icon ??
        (Glyph ? (
          <Glyph
            weight="regular"
            aria-hidden="true"
            className="workspace-state-mark"
            data-tone={badge.tone}
          />
        ) : (
          <StatusDot
            variant={dot}
            label={badge.label}
            aria-hidden="true"
            data-tone={badge.tone}
          />
        ))
      }
    />
  );
}

/**
 * The one status chip. With a `domain` and `state` it reads the badge table
 * and renders nothing visible for a default state (Published, OK, Observed),
 * only its name for assistive technology. With `tone` and `label` it always
 * renders. The label is always text; the dot adds colour and is hidden from
 * assistive technology.
 */
export function StateBadge(
  props:
    | { domain: BadgeDomain; state: string; tone?: never; label?: never }
    | { tone: Tone; label: string; icon?: ReactNode; domain?: never },
) {
  if (props.domain === undefined)
    return (
      <Chip
        badge={{ tone: props.tone, label: props.label }}
        icon={props.icon}
      />
    );
  const badge = badgeFor(props.domain, props.state);
  if (badge.isDefault) return <span className="sr-only">{badge.label}</span>;
  return <Chip badge={badge} />;
}

/**
 * A state column's cell, never empty: a default state (OK, Fresh, Observed)
 * is a quiet dot where a chip's dot would sit, named by its tooltip and for
 * assistive technology; every other state is its chip. Unknown and Asleep
 * carry their own glyphs, so neither reads as OK.
 */
export function StateCell({
  domain,
  state,
  labelled = false,
}: {
  domain: BadgeDomain;
  state: string;
  /** Write the default state's word beside its dot, where no column names it. */
  labelled?: boolean;
}) {
  const badge = badgeFor(domain, state);
  if (!badge.isDefault) return <Chip badge={badge} />;
  if (labelled)
    return (
      <span
        className="workspace-state-quiet"
        data-tone={badge.tone}
        data-labelled="true"
      >
        <StatusDot
          variant={TONES[badge.tone].dot}
          label={badge.label}
          aria-hidden="true"
        />
        {badge.label}
      </span>
    );
  return (
    <span
      className="workspace-state-quiet"
      data-tone={badge.tone}
      role="img"
      aria-label={badge.label}
      title={badge.label}
    >
      <StatusDot
        variant={TONES[badge.tone].dot}
        label={badge.label}
        aria-hidden="true"
      />
    </span>
  );
}

/** A state named in a transition without a chip. */
function StateWord({ badge }: { badge: Badge }) {
  return <span className="workspace-transition-word">{badge.label}</span>;
}

/** A change of state: the states it left as plain words, then the one it
 * entered. Only an exception gets a chip, so a row that recovered is quiet and
 * a row that broke stands out. A first sighting has no state to leave. */
export function StateTransition({
  domain,
  from,
  via,
  to,
}: {
  domain: BadgeDomain;
  from: string | null | undefined;
  /** A state passed through on the way, for a change that came back. */
  via?: string | null;
  to: string;
}) {
  const entered = badgeFor(domain, to);
  const step = (
    <>
      <ArrowRightIcon
        weight="regular"
        aria-hidden="true"
        className="workspace-transition-mark"
      />
      <span className="sr-only">to</span>
    </>
  );
  return (
    <span className="workspace-transition">
      {from ? (
        <>
          <StateWord badge={badgeFor(domain, from)} />
          {step}
        </>
      ) : (
        <span className="sr-only">First seen</span>
      )}
      {via && (
        <>
          <StateWord badge={badgeFor(domain, via)} />
          {step}
        </>
      )}
      {entered.isDefault ? (
        <StateWord badge={entered} />
      ) : (
        <Chip badge={entered} />
      )}
    </span>
  );
}

const TIER_GLYPHS: Record<string, Icon> = {
  open: GlobeSimpleIcon,
  public: GlobeSimpleIcon,
  restricted: ShieldIcon,
  internal: ShieldIcon,
  private: LockSimpleIcon,
  intimate: LockSimpleIcon,
  closed: LockSimpleIcon,
};

/** A record's classification as a glyph: a globe when open, a shield when
 * restricted, a lock when private. In a row the name is its accessible name
 * and tooltip; as a fact (`named`) the word is written beside the glyph. */
export function TierMark({
  tier,
  named = false,
}: {
  tier: string | null | undefined;
  named?: boolean;
}) {
  if (!tier) return null;
  const name = `${sentenceCase(tier)} tier`;
  const Glyph = TIER_GLYPHS[tier.toLowerCase()] ?? CircleDashedIcon;
  if (named)
    return (
      <span className="workspace-tier" data-tier={tier.toLowerCase()}>
        <Glyph weight="regular" aria-hidden="true" />
        {sentenceCase(tier)}
      </span>
    );
  return (
    <span
      className="workspace-tier"
      data-tier={tier.toLowerCase()}
      role="img"
      aria-label={name}
      title={name}
    >
      <Glyph weight="regular" aria-hidden="true" />
    </span>
  );
}

/** Reserve a stable slot for pending evidence using the shared status primitive. */
export function PendingChangesIndicator({ pending }: { pending: boolean }) {
  return (
    <HStack
      className="workspace-pending-slot"
      vAlign="center"
      hAlign="center"
      aria-hidden="true"
    >
      {pending && (
        <StatusDot
          variant="warning"
          label="Unpublished edits"
          className="workspace-pending-dot"
        />
      )}
    </HStack>
  );
}
