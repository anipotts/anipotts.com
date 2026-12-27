import React, { useMemo } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import type { RecordChange } from "../../lib/record-changes";
import { reviewDiff } from "../../lib/review-diff";
import { textDiff } from "../../lib/text-diff";

/** Markdown reads as its words, unless only a link or an image changed. */
const plain = (text: string) =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, (_, alt: string) => `Image: ${alt}`)
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/^#+ |[*_`]{1,3}/gmu, "");

type Part = ReturnType<typeof textDiff>[number];

/** One edited passage: marked word by word when it is mostly the same text,
 * otherwise the old passage and then the new one. */
function passage(before: string, after: string): Part[] {
  const same = plain(before) === plain(after);
  const [old, next] = same ? [before, after] : [plain(before), plain(after)];
  const parts = textDiff(old, next);
  const kept = parts
    .filter((part) => part.kind === "equal")
    .reduce((total, part) => total + part.text.trim().length, 0);
  if (kept * 2 >= Math.min(old.length, next.length)) return parts;
  return [
    ...(old.trim()
      ? [{ kind: "removed" as const, text: `${old.trim()}\n` }]
      : []),
    ...(next.trim() ? [{ kind: "added" as const, text: next.trim() }] : []),
  ];
}

function Change({ label, before, after }: RecordChange) {
  const passages = useMemo(
    () =>
      reviewDiff(before, after)
        .filter((hunk) => hunk.kind === "changed")
        .map(({ before, after }) => {
          const text = (lines: typeof before) =>
            lines.map((line) => line.text + line.ending).join("");
          return passage(text(before), text(after));
        })
        .filter((parts) => parts.some((part) => part.text.trim())),
    [before, after],
  );
  return (
    <VStack gap={1}>
      <Text weight="semibold">{label}</Text>
      {passages.map((parts, index) => (
        <p key={index} className="what-changed-passage">
          {parts.map((part, index) =>
            part.kind === "removed" ? (
              <del key={index}>{part.text}</del>
            ) : part.kind === "added" ? (
              <ins key={index}>{part.text}</ins>
            ) : (
              <React.Fragment key={index}>{part.text}</React.Fragment>
            ),
          )}
        </p>
      ))}
    </VStack>
  );
}

/** The edits between two versions in plain reading: what the part is called,
 * then only its changed passages, with old words struck and new ones marked. */
export function WhatChanged({ changes }: { changes: RecordChange[] }) {
  return (
    <VStack gap={4} className="what-changed" role="region" aria-label="Changes">
      {changes.length ? (
        changes.map((change) => <Change key={change.label} {...change} />)
      ) : (
        <Text color="secondary">Nothing changed.</Text>
      )}
    </VStack>
  );
}
