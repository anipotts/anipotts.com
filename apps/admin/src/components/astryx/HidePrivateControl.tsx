import React from "react";
import { Button } from "@astryxdesign/core/Button";
import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import { setHidePrivate, useHidePrivate } from "../../lib/hide-private";

/** The one switch for private content, for the whole admin. It covers private
 * articles and records while someone else can see the screen. */
export function HidePrivateControl() {
  const hidden = useHidePrivate();
  const Glyph = hidden ? EyeSlashIcon : EyeIcon;
  return (
    <Button
      className="admin-hide-private"
      label="Hide private"
      tooltip={hidden ? "Private is hidden. Show it" : "Hide private"}
      isIconOnly
      variant={hidden ? "secondary" : "ghost"}
      size="md"
      aria-pressed={hidden}
      icon={<Glyph size={18} aria-hidden="true" />}
      onClick={() => setHidePrivate(!hidden)}
    />
  );
}
