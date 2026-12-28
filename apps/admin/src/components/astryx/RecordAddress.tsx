import { useState } from "react";
import { CopySimpleIcon, GlobeSimpleIcon } from "@phosphor-icons/react";
import { HStack } from "@astryxdesign/core/HStack";
import type { UnpublishableRecord } from "../../lib/editorial-visibility";
import { recordAddresses, setRecordAddress } from "../../lib/record-address";
import { typedAddress } from "../../lib/typed-text";
import { validWritingId } from "../../lib/writing-draft";
import { IconButton, TextInput } from "./WritingControls";

/** Where a piece lives on the website. Once it has been published, a new
 * address keeps the old one forwarding to it. */
export function RecordAddress({
  record,
  source,
  address,
  publishedSource,
  disabled,
  error,
  publicUrl,
  onChange,
}: {
  record: UnpublishableRecord;
  source: string;
  address: string;
  /** The public text, once there is one. */
  publishedSource?: string;
  disabled?: boolean;
  error?: string;
  /** The live page, when the piece is on the site. */
  publicUrl?: string;
  onChange: (source: string) => void;
}) {
  /** What is typed while it can't be an address yet. */
  const [typed, setTyped] = useState<string | null>(null);
  const folder = record.kind === "work" ? "/work/" : "/writing/";
  const published =
    publishedSource === undefined
      ? null
      : recordAddresses(record, publishedSource).address;
  const message = typed === null ? error : "Use letters, numbers and hyphens";
  const field = (
    <TextInput
      label={`Address after ${folder}`}
      // Always one line, so typing a new address moves nothing.
      description={
        published === null
          ? undefined
          : published === address
            ? "Changing it keeps old links working"
            : "Old links will forward here"
      }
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
        onChange(setRecordAddress(record, source, next, publishedSource));
      }}
      onBlur={() => setTyped(null)}
    />
  );
  if (!publicUrl) return field;
  return (
    <HStack gap={1} vAlign="start" className="editor-address">
      {field}
      <IconButton
        label="Copy address"
        tooltip="Copy address"
        variant="ghost"
        icon={<CopySimpleIcon weight="regular" aria-hidden="true" />}
        onClick={() => void navigator.clipboard?.writeText(publicUrl)}
      />
      <IconButton
        label="Open on site"
        tooltip="Open on site"
        variant="ghost"
        icon={<GlobeSimpleIcon weight="regular" aria-hidden="true" />}
        href={publicUrl}
        target="_blank"
        rel="noopener noreferrer"
      />
    </HStack>
  );
}
