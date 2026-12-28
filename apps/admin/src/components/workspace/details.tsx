/** A record's facts, history, ids and values. */
import React, { type ReactNode, useId, useState, useEffect } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { CheckIcon, CopySimpleIcon } from "@phosphor-icons/react";
import { brandMark } from "@anipotts/brand/marks";
import { countNoun, keyLabel, appMark } from "../../lib/naming";
import { BrandTile } from "../BrandTile";
import { shortValue, countText } from "./format";
import { wholeWords } from "./cells";

/**
 * A titled part of an open item: its runs, its changes, its history. The
 * title is the facts' own size, semibold, with the count muted beside it, so
 * every section in a panel reads as one list of parts.
 */
export function FactSection({
  title,
  count,
  countTitle,
  level = 3,
  children,
}: {
  title: string;
  count?: ReactNode;
  countTitle?: string;
  level?: 2 | 3;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="workspace-fact-section">
      <Heading level={level} id={id} className="workspace-fact-heading">
        {title}
        {count !== undefined && (
          <span className="workspace-count" title={countTitle}>
            {count}
          </span>
        )}
      </Heading>
      {children}
    </section>
  );
}

/**
 * Label and value pairs in two aligned columns: a muted label column, then
 * the value, which wraps rather than overflows. The pairs stack, label over
 * value, on phones and in a narrow panel. Empty values are left out.
 */
export function DefinitionList({
  items,
  label,
}: {
  items: ReadonlyArray<readonly [label: string, value: ReactNode]>;
  /** The list's accessible name, when a heading does not give it one. */
  label?: string;
}) {
  const shown = items.filter(
    ([, value]) => value !== null && value !== undefined && value !== "",
  );
  if (!shown.length) return null;
  return (
    <dl className="workspace-definitions" aria-label={label}>
      {shown.map(([name, value]) => (
        <div key={name} className="workspace-definition">
          <dt>{name}</dt>
          {/* A text value wraps between whole words: an id or a date
              ("pc.reader-key", "2026-10-01") never splits at a hyphen. */}
          <dd>{typeof value === "string" ? wholeWords(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What happened to one record, newest first: a change of state, a run, a
 * saved revision. The time shares the facts' label column, what happened
 * lines up with their values, and a figure or the row's actions end the
 * line. Every panel draws its history with this, never a small table. */
export function HistoryList({
  items,
  label,
}: {
  items: ReadonlyArray<{
    key: string | number;
    at: ReactNode;
    value: ReactNode;
    /** A sentence about the event, under what happened. */
    detail?: ReactNode;
    /** A figure or icon buttons, at the line's end. */
    end?: ReactNode;
    /** Opened under the whole row, such as a comparison. */
    expanded?: ReactNode;
  }>;
  label: string;
}) {
  return (
    <ol className="workspace-history" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className="workspace-history-item">
          <span className="workspace-history-at">{item.at}</span>
          <span className="workspace-history-value">{item.value}</span>
          {item.end && (
            <span className="workspace-history-end">{item.end}</span>
          )}
          {item.detail && (
            <span className="workspace-history-detail">{item.detail}</span>
          )}
          {item.expanded && (
            <div className="workspace-history-expanded">{item.expanded}</div>
          )}
        </li>
      ))}
    </ol>
  );
}

export type InfoItem = readonly [label: string, value: ReactNode];

/** An id, hash or path as an item of an InfoList: short, with a copy button. */
export const copyItem = (
  label: string,
  value: string | null | undefined,
  display?: string,
): InfoItem => [
  label,
  value ? <CopyValue value={value} label={label} display={display} /> : null,
];

/**
 * Everything known about an open item, as its panel's Details button shows it:
 * one row for each fact, the label at the start and the value at the end, in
 * unnamed groups with space between them. The usual order is where and when,
 * then what kind, then ids. Empty values are left out, then empty groups.
 */
export function InfoList({
  groups,
  children,
}: {
  groups: ReadonlyArray<ReadonlyArray<InfoItem>>;
  /** What is a list of its own, such as a record's earlier versions. */
  children?: ReactNode;
}) {
  const shown = groups
    .map((items) =>
      items.filter(
        ([, value]) => value !== null && value !== undefined && value !== "",
      ),
    )
    .filter((items) => items.length > 0);
  return (
    <VStack gap={3} className="workspace-info">
      {shown.map((items) => (
        <VStack as="dl" key={items[0]![0]} className="workspace-info-group">
          {items.map(([name, value]) => (
            <HStack
              key={name}
              gap={4}
              vAlign="start"
              className="workspace-info-row"
            >
              <dt>{name}</dt>
              <dd>{typeof value === "string" ? wholeWords(value) : value}</dd>
            </HStack>
          ))}
        </VStack>
      ))}
      {children}
    </VStack>
  );
}

/** "Record ID" as a verb's object: "Copy record ID". */
const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

/**
 * A hash or id as a row shows it: shortened (a digest to its first 12
 * characters, anything else to the cell's ellipsis), the full value as the
 * tooltip, and a copy button that copies all of it. It never overflows.
 */
export function CopyValue({
  value,
  label,
  display,
}: {
  value: string;
  /** What the value is, for the button's name: "Record ID". */
  label: string;
  /** Shown in place of the shortened value. */
  display?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const name = `Copy ${lowerFirst(label)}`;
  return (
    <span className="workspace-copy-value">
      <code className="workspace-copy-text" title={value}>
        {display ?? shortValue(value)}
      </code>
      <Button
        label={name}
        tooltip={copied ? "Copied" : name}
        isIconOnly
        size="sm"
        variant="ghost"
        icon={
          copied ? (
            <CheckIcon weight="regular" aria-hidden="true" />
          ) : (
            <CopySimpleIcon weight="regular" aria-hidden="true" />
          )
        }
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
      />
      <span className="sr-only" role="status">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}

/** A value inside a chip: counts with the field's noun, booleans as Yes and
 * No, anything nested as compact JSON. */
function chipText(
  value: unknown,
  noun: readonly [string, string] | null,
): string {
  if (typeof value === "number")
    return Number.isFinite(value) ? countText(value, noun) : String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/**
 * An object as small inline chips, one per key. A key that names an app is
 * its tile: `{"chrome": 44}` in `browser_visits` reads [Chrome] "44 visits".
 * Other keys read as their label ("Title screened 3"). Counts sort largest
 * first. `field` is the object's own key, which names the list and gives
 * counts their noun; `noun` overrides it.
 */
export function ValueChips({
  value,
  field,
  noun,
  label,
  raw = false,
}: {
  value: unknown;
  field?: string;
  noun?: readonly [one: string, many: string] | null;
  label?: string;
  /** Keys are names as written (domains, repositories), not field names. */
  raw?: boolean;
}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return null;
  const unit = noun !== undefined ? noun : field ? countNoun(field) : null;
  const counts = entries.every(([, entry]) => typeof entry === "number");
  const ordered = counts
    ? [...entries].sort(
        ([a, left], [b, right]) =>
          (right as number) - (left as number) || a.localeCompare(b),
      )
    : entries;
  return (
    <ul
      className="workspace-chips"
      aria-label={label ?? (field ? keyLabel(field) : undefined)}
    >
      {ordered.map(([key, entry]) => {
        const app = appMark(key);
        const text = chipText(entry, unit);
        const name = app
          ? (brandMark(app)?.label ?? key)
          : raw
            ? key
            : keyLabel(key);
        return (
          <li
            key={key}
            className="workspace-chip"
            data-app={app ? "true" : undefined}
            title={`${name}: ${text}`}
          >
            {app ? (
              <BrandTile id={app} size={20} label={name} />
            ) : (
              <span className="workspace-chip-key">{name}</span>
            )}
            <span className="workspace-chip-value">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}
