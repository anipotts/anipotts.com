/**
 * Where a page was scrolled to, so Back returns to the same place. Main
 * scrolls beside the sidebar and the document scrolls on phones, so both are
 * read and only the one that moves is ever set.
 */
export type ViewScroll = { main: number; document: number };

const main = () => document.getElementById("astryx-app-shell-main");

export function readViewScroll(): ViewScroll {
  return {
    main: main()?.scrollTop ?? 0,
    document: document.scrollingElement?.scrollTop ?? 0,
  };
}

/** How long a page may take to grow back to the height it had. */
const GROWTH_MS = 4000;
/** The same for a page the person comes back to, whose private session may
 * wait on the network before it reads again (lib/private-session-store.ts). */
const RETURN_MS = 12_000;

/**
 * Puts a page back where it was. Its rows may still be on their way, so while
 * it is too short this follows its growth, until it gets there, the person
 * scrolls or types, or the time is up. With `hold` it keeps the place for that
 * whole time, since the page may yet shrink to its loading layout and grow
 * again. Returns a cancel.
 */
export function restoreViewScroll(
  to: ViewScroll,
  { hold = false }: { hold?: boolean } = {},
): () => void {
  const targets = [
    [main(), to.main],
    [document.scrollingElement, to.document],
  ] as const;
  const apply = () => {
    let there = true;
    for (const [scroller, top] of targets) {
      if (!scroller) continue;
      scroller.scrollTop = top;
      if (scroller.scrollTop < top - 1) there = false;
    }
    return there;
  };
  if ((apply() && !hold) || typeof ResizeObserver === "undefined")
    return () => undefined;
  const inputs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  const stop = () => {
    observer.disconnect();
    clearTimeout(limit);
    for (const input of inputs) window.removeEventListener(input, stop);
  };
  const observer = new ResizeObserver(() => {
    if (apply() && !hold) stop();
  });
  const limit = setTimeout(stop, hold ? RETURN_MS : GROWTH_MS);
  // Main holds more than the page (an empty nav box comes first), so every part
  // is watched; on phones the document grows with them.
  for (const part of main()?.children ?? [document.body])
    observer.observe(part);
  for (const input of inputs)
    window.addEventListener(input, stop, { passive: true });
  return stop;
}
