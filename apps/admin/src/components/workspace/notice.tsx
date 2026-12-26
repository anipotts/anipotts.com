/** What stands in for an empty, unconnected or failed list. */
import React, { type ReactNode, useContext } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import {
  type Icon,
  CircleDashedIcon,
  LinkBreakIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useOpenAIUI } from "./AdminUI";
import { Alert as OpenAIAlert } from "@openai/apps-sdk-ui/components/Alert";
import { EmptyMessage as OpenAIEmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import { SectionLevel } from "./page";

/** Notice and chip copy never ends on a period. */
const unpunctuated = (text: string) => text.replace(/\.\s*$/, "");

type NoticeKind = "empty" | "not-connected" | "error";
const NOTICE_ICONS: Record<NoticeKind, Icon> = {
  empty: CircleDashedIcon,
  "not-connected": LinkBreakIcon,
  error: WarningCircleIcon,
};

/** Replaces a table when there is nothing to show: no rows, no connection,
 * or a failed read. Same surface as the table it stands in for. */
export function StateNotice({
  kind,
  title,
  description,
  action,
  icon: Glyph = NOTICE_ICONS[kind],
  headingLevel,
}: {
  kind: NoticeKind;
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: Icon;
  headingLevel?: 2 | 3;
}) {
  const sectionLevel = useContext(SectionLevel);
  const openai = useOpenAIUI();
  const level = headingLevel ?? sectionLevel;
  const Title = `h${level}` as "h2" | "h3";
  if (openai)
    return (
      <div role={kind === "error" ? "alert" : undefined}>
        <OpenAIEmptyMessage fill="static">
          <OpenAIEmptyMessage.Icon
            color={kind === "error" ? "danger" : "secondary"}
          >
            <Glyph weight="regular" size={24} aria-hidden="true" />
          </OpenAIEmptyMessage.Icon>
          <OpenAIEmptyMessage.Title>
            <Title>{unpunctuated(title)}</Title>
          </OpenAIEmptyMessage.Title>
          {description && <p>{description}</p>}
          {action && (
            <OpenAIEmptyMessage.ActionRow>
              {action}
            </OpenAIEmptyMessage.ActionRow>
          )}
        </OpenAIEmptyMessage>
      </div>
    );
  return (
    <div
      className="workspace-notice"
      data-kind={kind}
      role={kind === "error" ? "alert" : undefined}
    >
      <span className="workspace-notice-icon">
        <Glyph weight="regular" size={24} aria-hidden="true" />
      </span>
      <VStack gap={1} className="workspace-notice-text">
        <Heading level={level} className="workspace-notice-title">
          {unpunctuated(title)}
        </Heading>
        {description && <p>{description}</p>}
        {action && (
          <HStack gap={2} wrap="wrap" className="workspace-notice-action">
            {action}
          </HStack>
        )}
      </VStack>
    </div>
  );
}

/** Above retained content: the rows below are not current, or a part failed. */
export function InlineNotice({
  tone,
  title,
  action,
  icon: Glyph = WarningCircleIcon,
}: {
  tone: "info" | "warning" | "error";
  title: string;
  action?: ReactNode;
  icon?: Icon;
}) {
  const openai = useOpenAIUI();
  if (openai)
    return (
      <div role={tone === "error" ? "alert" : "status"}>
        <OpenAIAlert
          color={tone === "error" ? "danger" : tone}
          title={unpunctuated(title)}
          actions={action}
          indicator={<Glyph weight="regular" />}
        />
      </div>
    );
  return (
    <Banner
      role={tone === "error" ? "alert" : "status"}
      status={tone}
      container="section"
      title={unpunctuated(title)}
      icon={<Glyph weight="regular" />}
      endContent={action}
    />
  );
}
