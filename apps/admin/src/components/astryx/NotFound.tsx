import React from "react";
import { Button } from "@astryxdesign/core/Button";
import { MapTrifoldIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { StateNotice, WorkspacePage } from "../workspace/Workspace";

/** The one not-found page, inside the shell so every way out stays in view.
 * Routes that reject a path answer with `Astro.rewrite("/404")`. */
export function NotFound() {
  return (
    <WorkspacePage title="Not found">
      <StateNotice
        kind="empty"
        icon={MapTrifoldIcon}
        title="Nothing at this address"
        action={
          <Button
            href="/"
            label="Overview"
            icon={<SquaresFourIcon size={18} aria-hidden="true" />}
          />
        }
      />
    </WorkspacePage>
  );
}
