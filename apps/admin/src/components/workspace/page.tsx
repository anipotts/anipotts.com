/** A page's title line and its sections. */
import React, {
  type ComponentProps,
  type ReactNode,
  createContext,
  useId,
} from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { CaretRightIcon } from "@phosphor-icons/react";
import { PageHeader } from "./PageHeader";

/** A page: the one header (PageHeader), then its parts. */
export function WorkspacePage({
  fill = false,
  children,
  ...header
}: Omit<
  ComponentProps<typeof PageHeader>,
  "className" | "ref" | "isTitleQuiet" | "view" | "data-editor-bar"
> & {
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
      <PageHeader {...header} />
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
