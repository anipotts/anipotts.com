/** A page's title line and its sections. */
import React, { type ReactNode, createContext, useId } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { CaretRightIcon } from "@phosphor-icons/react";
import { EasternClock } from "./clock";
import { countText } from "./format";

/** Page title, its count, one supporting line and the page's own actions.
 * The title line has one fixed height, the largest action's (36px, 44px on
 * phones), and carries the actions, the page's live status chips and then
 * the live Eastern clock, whose right edge is the line's on every page. The
 * meta line hangs below it; what does not fit beside the clock drops to a
 * line of its own under it, right-aligned (workspace.css). */
export function WorkspacePage({
  title,
  titleContent,
  count,
  countNoun = ["record", "records"],
  meta,
  badge,
  actions,
  status,
  clock,
  fill = false,
  children,
}: {
  title: string;
  /** Drawn for the title, when the page cannot show its words. */
  titleContent?: ReactNode;
  /** How many records the page lists, beside the title. */
  count?: number;
  countNoun?: readonly [string, string];
  /** A fixed clock for the page (a fixture read at its own moment, a test):
   * the Eastern clock shows it and never ticks, like the page's ages. */
  clock?: number;
  /** One short status line, only when the state needs it. It is not a live
   * region, so a ticking age is never announced. */
  meta?: ReactNode;
  /** A chip beside the title, such as Sample data. */
  badge?: ReactNode;
  actions?: ReactNode;
  /** Live state chips for the whole page, such as Status's counts, right
   * beside the clock. */
  status?: ReactNode;
  /** The page is exactly the window: its last part takes the height left over
   * and scrolls itself. For one embedded surface; lists let the page scroll. */
  fill?: boolean;
  children?: ReactNode;
}) {
  return (
    <VStack
      gap={5}
      className="workspace-page"
      data-fill={fill ? "true" : undefined}
    >
      <VStack gap={1} className="workspace-page-header">
        <div className="workspace-page-line">
          <HStack
            gap={3}
            vAlign="center"
            wrap="wrap"
            className="workspace-page-title"
          >
            <Heading level={1}>{titleContent ?? title}</Heading>
            {count !== undefined && (
              <Text color="secondary" className="workspace-count">
                {countText(count, countNoun)}
              </Text>
            )}
            {badge}
          </HStack>
          <div className="workspace-page-end">
            {actions && (
              <HStack
                gap={2}
                vAlign="center"
                className="workspace-page-actions"
              >
                {actions}
              </HStack>
            )}
            {status && <div className="workspace-page-status">{status}</div>}
            <EasternClock now={clock} />
          </div>
        </div>
        {meta && (
          <Text
            type="supporting"
            color="secondary"
            className="workspace-page-meta"
          >
            {meta}
          </Text>
        )}
      </VStack>
      {children}
    </VStack>
  );
}

/** Inside a section, a notice's title is one level below the section's. */
export const SectionLevel = createContext<2 | 3>(2);

/** A titled part of a page, such as a group of rows on the overview. With
 * `href` the heading is the link to the section's own page. */
export function WorkspaceSection({
  title,
  href,
  meta,
  actions,
  children,
}: {
  title: string;
  href?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <VStack gap={3} as="section" aria-labelledby={id}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={2} id={id}>
            {href ? (
              <a href={href} className="workspace-section-link">
                {title}
                <CaretRightIcon
                  weight="regular"
                  aria-hidden="true"
                  className="workspace-section-link-mark"
                />
              </a>
            ) : (
              title
            )}
          </Heading>
          {meta && (
            <Text type="supporting" color="secondary">
              {meta}
            </Text>
          )}
        </HStack>
        {actions && (
          <HStack gap={1} vAlign="center">
            {actions}
          </HStack>
        )}
      </HStack>
      <SectionLevel.Provider value={3}>{children}</SectionLevel.Provider>
    </VStack>
  );
}
