import { useEffect, useRef, useState } from "react";
import { escapeClosesPanel } from "../../lib/escape";
import { moveView, settleView } from "../../lib/motion";
import { OPS_V1_BOUNDS } from "../../lib/ops-v1";

/**
 * Which entry, alert or day is open, kept in the URL (`?entry=` on Status,
 * `?alert=` on Alerts, `?day=` on Health) with real history: opening from the
 * list pushes, another row picked beside an open one replaces it, so Back or
 * Escape always closes to the list, and focus returns to the row.
 */
export type OpsSelectionParam = "entry" | "alert" | "day";

/** The id a URL opens, when it names a well-formed catalog id. */
export function opsSelectionParam(
  search: string,
  param: OpsSelectionParam,
): string | null {
  const id = new URLSearchParams(search).get(param);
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
  const panel = useRef<HTMLElement | null>(null);
  const pushed = useRef(false);
  useEffect(() => {
    const read = (event: PopStateEvent) => {
      const next = opsSelectionParam(window.location.search, param);
      current.current = next;
      moveView(() => setSelected(next), { event });
      if (!next) trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [param]);
  useEffect(() => {
    if (!selected) return;
    const node = panel.current;
    // Beside the list the panel sticks in view; as the page (the list has
    // stepped aside) it starts at the top.
    const list = node?.previousElementSibling;
    const asPage =
      !(list instanceof HTMLElement) ||
      getComputedStyle(list).display === "none";
    if (asPage) node?.scrollIntoView?.({ block: "start" });
    node?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (escapeClosesPanel(event)) close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
    // `close` reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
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
  return { selected, open, close, panel };
}
