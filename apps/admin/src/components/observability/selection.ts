import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { healthDay } from "../../lib/data-routes";
import { escapeClosesPanel } from "../../lib/escape";
import { moveView, settleView } from "../../lib/motion";
import { OPS_V1_BOUNDS } from "../../lib/ops-v1";
import {
  readViewScroll,
  restoreViewScroll,
  type ViewScroll,
} from "../../lib/view-scroll";
import { PANEL_MIN_WIDTH } from "../astryx/SplitView";

/**
 * Which entry, alert or day is open, kept in the URL (`?entry=` on Status,
 * `?alert=` on Alerts, `?day=` on Health) with real history: opening from the
 * list pushes, another row picked beside an open one replaces it, so Back or
 * Escape always closes to the list, and focus returns to the row.
 */
export type OpsSelectionParam = "entry" | "alert" | "day";

/** The server draws these views too, where a layout effect only warns. */
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The id a URL opens, when it names a well-formed catalog id. */
export function opsSelectionParam(
  search: string,
  param: OpsSelectionParam,
): string | null {
  const id = new URLSearchParams(search).get(param);
  if (param === "day") return healthDay(id);
  return id && OPS_V1_BOUNDS.id.test(id) ? id : null;
}

export function opsSelectionHref(
  path: string,
  param: OpsSelectionParam,
  id: string,
) {
  return `${path}?${param}=${encodeURIComponent(id)}`;
}

export function useOpsSelection(
  initial: string | null,
  { path, param }: { path: string; param: OpsSelectionParam },
) {
  const [selected, setSelected] = useState(initial);
  // What is open or about to be: a change can wait a frame for its motion.
  const current = useRef(initial);
  const trigger = useRef<HTMLElement | null>(null);
  // State, not a ref: a linked panel mounts after its selection, once the
  // data arrives, and still takes focus then.
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const pushed = useRef(false);
  // Where the list was when a row replaced it, as one does on a phone.
  const place = useRef<ViewScroll | null>(null);
  useIsomorphicLayoutEffect(() => {
    if (selected || !place.current) return;
    const to = place.current;
    place.current = null;
    if (window.innerWidth < PANEL_MIN_WIDTH) return restoreViewScroll(to);
  }, [selected]);
  useEffect(() => {
    const read = (event: Event) => {
      // On the way to another page this one only leaves: the shell moves it.
      if (window.location.pathname.replace(/\/$/, "") !== path) return;
      const next = opsSelectionParam(window.location.search, param);
      if (next === current.current) return;
      current.current = next;
      moveView(() => setSelected(next), {
        event: event instanceof PopStateEvent ? event : undefined,
      });
      if (!next) trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener("popstate", read);
    // A link to this same page, from the sidebar or search, opens or closes
    // the panel in place.
    window.addEventListener("admin:workspace-navigation", read);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener("admin:workspace-navigation", read);
    };
  }, [param, path]);
  useEffect(() => {
    if (!selected) return;
    // Beside the list the panel sticks in view; as the page (the list has
    // stepped aside) it starts at the top.
    const list = panel?.previousElementSibling;
    const asPage =
      !(list instanceof HTMLElement) ||
      getComputedStyle(list).display === "none";
    if (asPage) panel?.scrollIntoView?.({ block: "start" });
    panel?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (escapeClosesPanel(event)) close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
    // `close` reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, panel]);
  const open = (id: string, from: HTMLElement) => {
    trigger.current = from;
    if (id === current.current) return;
    const beside = current.current !== null;
    current.current = id;
    const href = opsSelectionHref(path, param, id);
    // Another row beside an open one swaps in place; the first one opens.
    if (beside) {
      window.history.replaceState({ ops: id }, "", href);
      settleView();
      setSelected(id);
      return;
    }
    place.current = readViewScroll();
    window.history.pushState({ ops: id }, "", href);
    pushed.current = true;
    moveView(() => setSelected(id));
  };
  function close() {
    if (pushed.current && window.history.state?.ops) {
      pushed.current = false;
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", path);
    current.current = null;
    moveView(() => setSelected(null));
    trigger.current?.focus({ preventScroll: true });
  }
  return { selected, open, close, panelRef: setPanel };
}
