import React, { useState } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { CaretRightIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { RecordChange } from "../../lib/record-changes";
import { fold } from "../../lib/fold";
import { WhatChanged } from "./WhatChanged";
import { Button } from "./WritingControls";

export type PublishFix = {
  key: string;
  label: string;
  onClick?: () => void;
  href?: string;
};

export type PublishSheetProps = {
  title: string;
  /** Where readers find it. */
  address: string;
  /** What must be finished first. Each line goes to its own field. */
  fixes: PublishFix[];
  changes: RecordChange[];
  /** The website already has this very text. */
  isCurrent: boolean;
  isLive: boolean;
  isPublishing: boolean;
  /** Publishing cannot be used here at all. */
  isUnavailable?: boolean;
  /** `retry` names the button that tries again; null when that cannot help. */
  problem: { message: string; retry: string | null } | null;
  onPublish: () => void;
  onPreview?: () => void;
  siteHref?: string;
};

/** Everything Publish asks, on one small sheet: what and where, what is still
 * missing, and one button. Reading the edits is there for who wants it. */
export function PublishSheet({
  title,
  address,
  fixes,
  changes,
  isCurrent,
  isLive,
  isPublishing,
  isUnavailable = false,
  problem,
  onPublish,
  onPreview,
  siteHref,
}: PublishSheetProps) {
  const [reading, setReading] = useState(false);
  const blocked = fixes.length > 0;
  const message = isPublishing
    ? "Publishing takes a few seconds."
    : problem
      ? problem.message
      : isCurrent
        ? "The website has your latest version."
        : isLive
          ? "Your edits replace what’s on the website."
          : "It goes on the website for everyone.";
  return (
    <VStack gap={4} className="publish-sheet">
      <VStack gap={0}>
        <Text weight="semibold" className="publish-sheet-title">
          {title}
        </Text>
        <Text
          type="supporting"
          color="secondary"
          className="publish-sheet-title"
        >
          {address}
        </Text>
      </VStack>
      {blocked ? (
        <VStack gap={1} role="group" aria-label="Finish these first">
          <Text>Finish these first:</Text>
          <VStack gap={0} role="list">
            {fixes.map((fix) => (
              <VStack key={fix.key} role="listitem">
                <Button
                  variant="ghost"
                  className="publish-sheet-fix"
                  label={fix.label}
                  onClick={fix.onClick}
                  href={fix.href}
                  endContent={
                    <CaretRightIcon weight="regular" aria-hidden="true" />
                  }
                />
              </VStack>
            ))}
          </VStack>
        </VStack>
      ) : (
        <HStack gap={2} vAlign="start" role="status" aria-live="polite">
          {problem && !isPublishing && (
            <WarningCircleIcon
              weight="regular"
              size={20}
              className="publish-sheet-warning"
              aria-hidden="true"
            />
          )}
          <Text>{message}</Text>
        </HStack>
      )}
      <VStack gap={2}>
        {isCurrent && !problem && siteHref ? (
          <Button
            label="View on site"
            variant="primary"
            className="publish-sheet-main"
            href={siteHref}
            target="_blank"
            rel="noopener noreferrer"
          />
        ) : (
          <Button
            label={problem?.retry ?? (isLive ? "Update" : "Publish")}
            variant="primary"
            className="publish-sheet-main"
            isLoading={isPublishing}
            isDisabled={
              blocked ||
              isPublishing ||
              isUnavailable ||
              (isCurrent && !problem)
            }
            onClick={onPublish}
          />
        )}
        {onPreview && (
          <Button
            label="Preview"
            variant="ghost"
            className="publish-sheet-main"
            isDisabled={isPublishing}
            onClick={onPreview}
          />
        )}
      </VStack>
      {isLive && !isCurrent && changes.length > 0 && (
        <VStack gap={3}>
          <Button
            label={reading ? "Hide what changed" : "See what changed"}
            variant="ghost"
            size="sm"
            aria-expanded={reading}
            className="publish-sheet-reading"
            onClick={({ currentTarget }) =>
              fold(currentTarget.closest<HTMLElement>(".publish-sheet"), () =>
                setReading(!reading),
              )
            }
          />
          {reading && <WhatChanged changes={changes} />}
        </VStack>
      )}
    </VStack>
  );
}
