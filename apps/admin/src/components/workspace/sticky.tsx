/** A list's search and filters, which stay in view while the page scrolls. */
import React, { type ReactNode } from "react";
import { VStack } from "@astryxdesign/core/VStack";

/** Tells the page how tall the bar is, so column names stop beneath it. */
function measureBar(bar: HTMLElement | null) {
  const page = bar?.closest<HTMLElement>(".workspace-page");
  if (!bar || !page || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() =>
    page.style.setProperty("--workspace-bar-height", `${bar.offsetHeight}px`),
  );
  observer.observe(bar);
  return () => {
    observer.disconnect();
    page.style.removeProperty("--workspace-bar-height");
  };
}

/**
 * Holds what narrows the list under it, one per page. From 641px it stays at
 * the top of the page with the table's column names beneath it. On a phone it
 * scrolls away, since it would cover a third of the screen, and the column
 * names stay.
 */
export function StickyBar({
  gap,
  isSticky = true,
  children,
}: {
  gap?: 2;
  /** Off on a page that is read, where the same bar scrolls away. */
  isSticky?: boolean;
  children: ReactNode;
}) {
  return (
    <VStack
      ref={isSticky ? measureBar : undefined}
      gap={gap}
      className={isSticky ? "workspace-sticky-bar" : undefined}
    >
      {children}
    </VStack>
  );
}
