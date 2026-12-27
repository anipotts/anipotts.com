/** What a page draws where a value is withheld, never arrived, or is on its
 * way: always the page's own layout, at its own height. Loading is the only
 * one that moves. */
import React, { createContext, useContext, type ReactNode } from "react";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import { EyeSlashIcon, type Icon } from "@phosphor-icons/react";
import { useHidePrivate } from "../../lib/hide-private";
import { InlineNotice } from "./notice";

/** A bar has one of a few fixed sizes, never its value's: a length or a digit
 * count says something about what it covers. */
type Size = "figure" | "date" | "title" | "note" | "line";

/** A private value's place: a still bar, "Hidden" to assistive technology. */
export function Withheld({
  size = "figure",
  label = "Hidden",
}: {
  size?: Size;
  label?: string;
}) {
  return (
    <span className="workspace-withheld" data-size={size}>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Withheld prose: the same few lines whatever the text was. */
export function WithheldText({ lines = 3 }: { lines?: number }) {
  return (
    <p className="workspace-withheld-text">
      <span className="sr-only">Hidden</span>
      {Array.from({ length: lines }, (_, line) => (
        <span key={line} className="workspace-withheld" data-size="full" />
      ))}
    </p>
  );
}

const Covered = createContext(false);
export const CoverProvider = Covered.Provider;
export const useCovered = () => useContext(Covered);

/** A value that gives way to a still bar while its page is covered. */
export function Private({
  size,
  children,
}: {
  size?: Size;
  children: ReactNode;
}) {
  return useCovered() ? <Withheld size={size} /> : <>{children}</>;
}

/** Says why a page has bars where its values were. */
export function HiddenBadge() {
  return useHidePrivate() ? (
    <span className="workspace-hidden-badge">
      <Token
        size="sm"
        color="default"
        label="Private hidden"
        icon={<EyeSlashIcon weight="regular" size={14} aria-hidden="true" />}
      />
    </span>
  ) : null;
}

/** Something is down: what failed is named, and the page keeps its shape
 * below. `children` is the loading layout, drawn still. */
export function PartDown({
  title,
  icon,
  action,
  tone = "error",
  children,
}: {
  title: string;
  icon?: Icon;
  action?: ReactNode;
  tone?: "info" | "warning" | "error";
  children: ReactNode;
}) {
  return (
    <VStack gap={4}>
      <InlineNotice tone={tone} title={title} icon={icon} action={action} />
      <Still>{children}</Still>
    </VStack>
  );
}

/** A page's own layout while it is read, so nothing moves when the values
 * land. `label` is spoken; leave it out where a table inside says it. */
export function Loading({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <VStack className="workspace-loading" role={label ? "status" : undefined}>
      {label && <span className="sr-only">Loading {label}</span>}
      <VStack aria-hidden="true" inert>
        {children}
      </VStack>
    </VStack>
  );
}

/** A title before it is known; `label` is what is spoken. */
export function LoadingTitle({ label }: { label: string }) {
  return (
    <span className="workspace-loading">
      <Withheld size="title" label={label} />
    </span>
  );
}

/** The line under a page's title before it is known. */
export function LoadingMeta() {
  return (
    <span className="workspace-loading" aria-hidden="true">
      <Withheld size="line" />
    </span>
  );
}

/** An open item's facts on their way: labels, then values. */
export function LoadingFacts({
  label,
  rows = 6,
}: {
  label: string;
  rows?: number;
}) {
  return (
    <Loading label={label}>
      <dl className="workspace-definitions">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="workspace-definition">
            <dt>
              <Withheld size="date" />
            </dt>
            <dd>
              <Withheld size="title" />
            </dd>
          </div>
        ))}
      </dl>
    </Loading>
  );
}

/** A loading layout that waits for nothing. */
export function Still({ children }: { children: ReactNode }) {
  return (
    <VStack className="workspace-still" aria-hidden="true" inert>
      {children}
    </VStack>
  );
}
