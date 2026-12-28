import { useState } from "react";
import { CopySimpleIcon, GlobeSimpleIcon } from "@phosphor-icons/react";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import type { UnpublishableRecord } from "../../lib/editorial-visibility";
import { setRecordAddress, typedAddress } from "../../lib/record-address";
import { validWritingId } from "../../lib/writing-draft";
import { IconButton, TextInput } from "./WritingControls";

/** Where a piece lives on the website. It can change until the first publish.
 * After that it is a fact, with copy and, while it is live, open. */
export function RecordAddress({
  record,
  source,
  address,
  isFixed,
  disabled,
  error,
  publicUrl,
  onChange,
}: {
  record: UnpublishableRecord;
  source: string;
  address: string;
  isFixed: boolean;
  disabled?: boolean;
  error?: string;
  /** The live page, when the piece is on the site. */
  publicUrl?: string;
  onChange: (source: string) => void;
}) {
  /** What is typed while it can't be an address yet. */
  const [typed, setTyped] = useState<string | null>(null);
  const folder = record.kind === "work" ? "/work/" : "/writing/";
  if (!isFixed) {
    const message = typed === null ? error : "Use letters, numbers and hyphens";
    return (
      <TextInput
        label={`Address after ${folder}`}
        value={typed ?? address}
        isDisabled={disabled}
        status={message ? { type: "error", message } : undefined}
        onChange={(value) => {
          const next = typedAddress(value);
          if (!validWritingId(next)) {
            setTyped(next);
            return;
          }
          setTyped(null);
          onChange(setRecordAddress(record, source, next));
        }}
        onBlur={() => setTyped(null)}
      />
    );
  }
  const path = `${folder}${address}`;
  return (
    <VStack gap={1}>
      <span className="writing-control-label">Address</span>
      <HStack gap={1} vAlign="center" className="editor-address">
        <code className="editor-address-path" title={path}>
          {path}
        </code>
        <IconButton
          label="Copy address"
          tooltip="Copy address"
          variant="ghost"
          size="sm"
          icon={<CopySimpleIcon weight="regular" aria-hidden="true" />}
          onClick={() =>
            void navigator.clipboard?.writeText(
              publicUrl ?? `https://anipotts.com${path}`,
            )
          }
        />
        {publicUrl && (
          <IconButton
            label="Open on site"
            tooltip="Open on site"
            variant="ghost"
            size="sm"
            icon={<GlobeSimpleIcon weight="regular" aria-hidden="true" />}
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
          />
        )}
      </HStack>
    </VStack>
  );
}
