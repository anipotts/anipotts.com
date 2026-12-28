/** The one header every admin page starts with. */
import React, { type ReactNode, type Ref } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { CaretLeftIcon } from "@phosphor-icons/react";
import { EasternClock } from "./clock";
import { countText } from "./format";
import "./page-header.css";

/** The page this one was opened from. */
export type PageParent = {
  /** Its own title. Left out, only the way back shows. */
  label?: string;
  href: string;
  /** What a phone's back arrow says; "Back to" and the label by default. */
  backLabel?: string;
};

/** A page opened over this one in place, such as an editor's preview. */
export type PageView = { label: string; backLabel: string; onBack: () => void };

/**
 * One line, the same on every page: where you are at the start, what you can
 * do at the end, then the clock. The title's first letter, size and height
 * never change between pages, and from 641px the line stays in view while the
 * page scrolls under it.
 *
 * A page opened from another one keeps that page's title where it was and
 * writes its own after it ("Projects / claudemon"). A phone has a back arrow
 * there instead.
 */
export function PageHeader({
  title,
  titleContent,
  isTitleQuiet = false,
  parent,
  view,
  count,
  countNoun = ["record", "records"],
  meta,
  badge,
  actions,
  clock,
  className = "",
  ref,
  ...rest
}: {
  title: string;
  /** Drawn for the title, when the page cannot show its words. */
  titleContent?: ReactNode;
  /** The page shows its own title right under the line, so this one waits
   * until that has scrolled away. Its room is kept, and it is still read out. */
  isTitleQuiet?: boolean;
  parent?: PageParent;
  view?: PageView;
  /** How many records the page lists, beside the title. */
  count?: number;
  countNoun?: readonly [string, string];
  /** One short status, only when the state needs it. It is not a live region,
   * so a ticking age is never announced. */
  meta?: ReactNode;
  /** A chip beside the title, such as Sample data. */
  badge?: ReactNode;
  actions?: ReactNode;
  /** A fixed clock for the page (a fixture read at its own moment, a test):
   * the Eastern clock shows it and never ticks, like the page's ages. */
  clock?: number;
  className?: string;
  ref?: Ref<HTMLElement>;
  "data-editor-bar"?: string;
}) {
  const back = view ? view.backLabel : parentBack(parent);
  const arrow = <CaretLeftIcon weight="regular" aria-hidden="true" />;
  return (
    <header
      {...rest}
      ref={ref}
      className={`workspace-page-header ${className}`}
    >
      <HStack gap={3} vAlign="center" className="workspace-page-title">
        {view ? (
          <button
            type="button"
            className="workspace-page-back"
            aria-label={back}
            title={back}
            onClick={view.onBack}
          >
            {arrow}
          </button>
        ) : (
          parent && (
            <a
              href={parent.href}
              className="workspace-page-back"
              data-only={parent.label ? undefined : "true"}
              aria-label={back}
              title={back}
            >
              {arrow}
            </a>
          )
        )}
        {parent?.label && (
          <a href={parent.href} className="workspace-page-parent">
            {parent.label}
          </a>
        )}
        <div
          className="workspace-page-name"
          data-quiet={isTitleQuiet ? "true" : undefined}
          title={view || titleContent ? undefined : title}
        >
          {parent?.label && <Slash />}
          <Heading level={1}>
            {view ? (
              <button
                type="button"
                title={view.backLabel}
                className="workspace-page-parent"
                onClick={view.onBack}
              >
                {title}
              </button>
            ) : (
              (titleContent ?? title)
            )}
          </Heading>
        </div>
        {view && (
          <span className="workspace-page-view">
            <Slash />
            {view.label}
          </span>
        )}
        {count !== undefined && (
          <Text color="secondary" className="workspace-count">
            {countText(count, countNoun)}
          </Text>
        )}
        {badge && (
          <HStack gap={2} vAlign="center" className="workspace-page-badges">
            {badge}
          </HStack>
        )}
        {meta && (
          <Text
            type="supporting"
            color="secondary"
            className="workspace-page-meta"
          >
            {meta}
          </Text>
        )}
      </HStack>
      <HStack gap={4} vAlign="center" className="workspace-page-end">
        {actions && (
          <HStack gap={2} vAlign="center" className="workspace-page-actions">
            {actions}
          </HStack>
        )}
        <EasternClock now={clock} />
      </HStack>
    </header>
  );
}

const parentBack = (parent?: PageParent) =>
  parent?.backLabel ?? (parent?.label ? `Back to ${parent.label}` : "Back");

const Slash = () => (
  <span className="workspace-page-slash" aria-hidden="true">
    /
  </span>
);
