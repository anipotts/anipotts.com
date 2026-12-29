import { flushSync } from "react-dom";
import { settleTide, turnTide } from "@anipotts/brand/tide";
import { settleFold } from "./fold";

/**
 * The one way an admin screen changes shape or place: a page switch, a panel
 * opening or closing, the sidebar folding, the theme. Pass the state change;
 * the browser holds the old picture, applies it, then moves the sheet and the
 * panel together while the contents dissolve (styles/motion.css). Links that
 * load a document get the same motion from CSS alone. Say `page` when another
 * page takes the sheet: its text leaves before the new text arrives. Say
 * `card` when both pages have the next step card, which then stays put.
 *
 * The change always happens. It is only instant when the person asked for
 * less motion, the tab is hidden, the browser has already animated a swipe
 * back, or a modal is open, which would vanish under the moving sheet.
 */
export function moveView(
  update: () => void,
  {
    event,
    page = false,
    card = false,
  }: { event?: PopStateEvent; page?: boolean; card?: boolean } = {},
): void {
  settleView();
  settleFold();
  const change = joined ? both(joined, update) : update;
  joined = null;
  if (!canMove(event)) return change();
  let done = false;
  const apply = () => {
    if (done) return;
    done = true;
    if (waiting === apply) waiting = null;
    change();
  };
  waiting = apply;
  const root = document.documentElement;
  root.toggleAttribute("data-motion-card", card);
  const moving = document.startViewTransition(() => {
    const before = panelIsOpen();
    flushSync(apply);
    root.dataset.motion =
      (page ? "page" : "same") + (panelIsOpen() !== before ? " panel" : "");
  });
  latest = moving;
  // A newer change or a hidden tab skips the picture, never the update.
  moving.ready.catch(() => {});
  moving.finished
    .catch(() => {})
    .finally(() => {
      if (latest !== moving) return;
      delete root.dataset.motion;
      root.removeAttribute("data-motion-card");
    });
}

/** Light and dark change behind the tide, as they do on the public site: night
 * comes down the screen, day rises. The whole screen turns as one picture, so
 * it also works with a panel, a drawer or a dialog open. A choice that looks
 * the same (system, when the system already matches) needs no water. */
export function moveTheme(
  update: () => void,
  { from, to }: { from: "light" | "dark"; to: "light" | "dark" },
): void {
  settleView();
  settleFold();
  const change = joined ? both(joined, update) : update;
  joined = null;
  if (from === to) return change();
  turnTide(to === "dark", () => flushSync(change));
}

/** Leaves a change for the next move to carry, so two changes from one act (a
 * result that opens a page and closes search) make one motion. Call what it
 * returns once that move had its chance: a change nothing carried moves then,
 * on its own. */
export function joinView(update: () => void): () => void {
  joined = update;
  return () => {
    if (joined !== update) return;
    joined = null;
    moveView(update);
  };
}

/** A page drawn in place starts at the top the way a loaded page does: main's
 * own scroller beside the sidebar, the document on phones. Call it inside the
 * change, so the old picture keeps its place. Back and forward, and a panel
 * opening beside its list, leave the scroll alone. */
export function pageTop(): void {
  document.getElementById("astryx-app-shell-main")?.scrollTo?.(0, 0);
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
}

/** Applies a change still waiting for its frame, so the next one lands after
 * it. An instant change that follows a moving one calls this first. */
export function settleView(): void {
  waiting?.();
  settleTide();
}

const both = (first: () => void, then: () => void) => () => {
  first();
  then();
};

let joined: (() => void) | null = null;
let waiting: (() => void) | null = null;
let latest: ViewTransition | null = null;

function canMove(event?: PopStateEvent): boolean {
  return (
    typeof document.startViewTransition === "function" &&
    document.visibilityState === "visible" &&
    !event?.hasUAVisualTransition &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.querySelector("dialog:modal")
  );
}

function panelIsOpen(): boolean {
  return Boolean(
    document.querySelector(
      '.admin-split-grid[data-panel-open="true"], .record-inspector',
    ),
  );
}
