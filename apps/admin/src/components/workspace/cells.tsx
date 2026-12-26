/** Text and number cells. */
import React, { type ReactNode } from "react";
import { Text } from "@astryxdesign/core/Text";
import { countText, durationText } from "./format";

/** A word longer than this is not kept whole: it may break anywhere, so a
 * hash or a path never overflows a narrow cell. */
const WORD_KEEP_MAX = 24;

/** A text's words as unbreakable boxes with real spaces between them, so a
 * line that runs out ends in an ellipsis after a whole word, never inside a
 * word or a number ("expired 59d ago", never "expired 59…"), and a word
 * that does not fit wraps whole (onto a clamp's hidden line when clamped). */
export function wholeWords(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  text.split(/(\s+)/).forEach((part, index) => {
    if (!part) return;
    if (/^\s+$/.test(part)) {
      out.push(" ");
      return;
    }
    if (part.length > WORD_KEEP_MAX) out.push(part);
    else
      out.push(
        <span key={index} className="workspace-word">
          {part}
        </span>,
      );
  });
  return out;
}

/** A text on `lines` lines that ends after a whole word (wholeWords), for a
 * cell that is not a DetailText (a summary). Its container keeps its own
 * type; this only lays out and clamps the words. */
export function WordSafeText({
  children,
  lines = 1,
  title,
}: {
  children: string;
  lines?: 1 | 2;
  /** The full text on hover, where no container carries it. */
  title?: string;
}) {
  return (
    <span className="workspace-detail-words" data-lines={lines} title={title}>
      {wholeWords(children)}
    </span>
  );
}

/** A short detail beside a row's title: one line that ends in an ellipsis,
 * its full text on hover. Muted: the title leads the row. With `lines`, a
 * string detail wraps onto that many lines and ends after a whole word
 * (wholeWords), its full text on hover; its words keep their spaces, so it
 * reads and copies as one text. On a row's line 2 it reads whole. */
export function DetailText({
  children,
  tooltip,
  lines,
}: {
  children: ReactNode;
  /** The full text when the child is not a string, or says more. */
  tooltip?: string | null;
  lines?: 1 | 2;
}) {
  const title = tooltip ?? (typeof children === "string" ? children : null);
  if (lines && typeof children === "string")
    return (
      <span
        className="workspace-detail-text"
        data-lines={lines}
        title={title || undefined}
      >
        <WordSafeText lines={lines}>{children}</WordSafeText>
      </span>
    );
  return (
    <span className="workspace-detail-text" title={title || undefined}>
      {/* Where it wraps (a panel's list), a word, a number or an id such
          as "pc.reader-key" or "2026-10-01" never splits at its hyphen. */}
      {typeof children === "string" ? wholeWords(children) : children}
    </span>
  );
}

/** What a figure cell shows without a value: the given text, muted, or
 * nothing visible and "Not recorded" for assistive technology. */
export function NoValue({ text }: { text?: string }) {
  return text ? (
    <Text color="secondary" className="workspace-figure">
      {text}
    </Text>
  ) : (
    <span className="sr-only">Not recorded</span>
  );
}

const compactCountFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const scientificCountFormat = new Intl.NumberFormat("en-US", {
  notation: "scientific",
  maximumFractionDigits: 1,
});

/** A count in tabular figures, with its noun when it has one ("44 visits"). */
export function Figure({
  value,
  noun,
  empty,
  compact = false,
}: {
  value: number | null | undefined;
  noun?: readonly [one: string, many: string] | null;
  empty?: string;
  /** Compact large counts in fixed-width cells; retain the exact accessible value. */
  compact?: boolean;
}) {
  if (value == null || !Number.isFinite(value)) return <NoValue text={empty} />;
  const exact = countText(value, noun);
  if (!compact || Math.abs(value) < 1000)
    return <span className="workspace-figure">{exact}</span>;
  const short = (
    Math.abs(value) >= 1e15 ? scientificCountFormat : compactCountFormat
  ).format(value);
  return (
    <span className="workspace-figure" title={exact}>
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{exact}</span>
    </span>
  );
}

/** How long something took: "84ms", "8.4s", "1m 24s". Give `ms` (an event's
 * duration) or `seconds` (a status row's `last_duration_s`). */
export function Duration({
  ms,
  seconds,
  empty,
}: {
  ms?: number | null;
  seconds?: number | null;
  empty?: string;
}) {
  const text = durationText(ms ?? (seconds == null ? null : seconds * 1000));
  if (text === null) return <NoValue text={empty} />;
  return <span className="workspace-figure workspace-duration">{text}</span>;
}
