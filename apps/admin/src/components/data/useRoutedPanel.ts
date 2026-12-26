import { useEffect, useRef, type RefObject } from "react";
import type { DataNavigate } from "./DataNotices";

/** Keys an element listens to that Escape belongs to instead. */
const OWNS_ESCAPE =
  "input, textarea, select, [contenteditable], [role='dialog'], [role='menu'], [role='listbox']";

/**
 * The open item of a Data list, which its URL names. Opening from the list
 * pushes; another row beside an open one replaces it, so Back, Escape and the
 * close button always land on the list. Focus moves to the panel, then back
 * to the row that opened it. The shell animates the change.
 */
export function useRoutedPanel({
  id,
  itemHref,
  listHref,
  navigate,
  list,
}: {
  id: string | null;
  itemHref: (id: string) => string;
  listHref: string;
  navigate: DataNavigate;
  list: RefObject<HTMLElement | null>;
}) {
  const panel = useRef<HTMLElement>(null);
  const pushedFor = useRef<string | null>(null);
  const shown = useRef(id);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const previous = shown.current;
    shown.current = id;
    if (id !== pushedFor.current) pushedFor.current = null;
    if (id)
      requestAnimationFrame(() =>
        panel.current?.focus({ preventScroll: true }),
      );
    else if (previous)
      requestAnimationFrame(() => {
        // The row that opened it, or after a direct visit the row it names.
        const row = opener.current?.isConnected
          ? opener.current
          : list.current?.querySelector<HTMLElement>(
              `a[href="${itemHref(previous)}"]`,
            );
        opener.current = null;
        row?.focus({ preventScroll: true });
      });
    // The URL's id is the only thing that opens or closes the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const close = () => {
    if (pushedFor.current === id) window.history.back();
    else navigate(listHref);
  };
  useEffect(() => {
    if (!id) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if ((event.target as Element | null)?.closest?.(OWNS_ESCAPE)) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const select = (next: string, trigger: HTMLElement) => {
    // A first item may still be waiting a frame to open (lib/motion.ts).
    const opening = id === null && pushedFor.current !== null;
    if (next === (opening ? pushedFor.current : id)) return;
    opener.current = trigger;
    const replace = opening || id !== null;
    pushedFor.current =
      !replace || opening || pushedFor.current === id ? next : null;
    navigate(itemHref(next), { replace });
  };
  return { panel, select, close };
}
