/** Stepping back between the site and admin, for the owner on a desktop. The
 * whole screen is admin's blue card seen from up close: on the way in the view
 * pulls back until the card is one piece of the overview, on the way out it
 * moves in until the card is the screen. They are two origins, so each side
 * plays its half and hands over on the card's plain blue.
 *
 * Everyone else, and every other admin page, gets the tide (`tide.ts`). */

/** The card's blue. Admin's `--next-step-ground` is the same pair. */
export const STEP_GROUND = { light: "#245dbe", dark: "#2b5fb4" } as const;
export const stepGround = (dark: boolean) =>
  STEP_GROUND[dark ? "dark" : "light"];

const DESKTOP =
  "(min-width: 1024px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";
export const canStep = () => !document.hidden && matchMedia(DESKTOP).matches;

/** Admin leaves this on the owner's own browser once it has opened. It only
 * picks the motion; Cloudflare Access alone decides who gets in. */
export const OWNER_MARK = "ap-owner";
export const knowsAdmin = () =>
  new RegExp(`(?:^|;\\s*)${OWNER_MARK}=1(?:;|$)`).test(document.cookie);

/** A line of the site's own public words, on its way to a line of the card:
 * text, left, middle, size, weight, letter spacing, display face or not. */
export type Word = [string, number, number, number, number, number, 0 | 1];

/** Reads where an element's words stand. Undefined when out of view. */
export function readWord(el: Element | null): Word | undefined {
  const text = el?.textContent?.trim();
  if (!el || !text) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const box = range.getBoundingClientRect();
  if (!box.width || box.top < 0 || box.bottom > innerHeight) return;
  const style = getComputedStyle(el);
  return [
    text.slice(0, 80),
    Math.round(box.left),
    Math.round(box.top + box.height / 2),
    parseFloat(style.fontSize),
    Number(style.fontWeight) || 400,
    parseFloat(style.letterSpacing) || 0,
    /AP Structural/u.test(style.fontFamily.split(",")[0]!) ? 1 : 0,
  ];
}

export type Area = { x: number; y: number; width: number; height: number };

/** The view at `t`: 0 is so close that the card covers the screen and its
 * round corners are past the edges, 1 is the page at rest. The zoom slows
 * evenly, so near and far take the same time. */
export function cameraAt(
  card: Area,
  screen: { width: number; height: number },
  t: number,
): { x: number; y: number; scale: number } {
  const close = Math.max(
    (screen.width + 56) / card.width,
    (screen.height + 56) / card.height,
    1.01,
  );
  const scale = close ** (1 - t);
  const near = (scale - 1) / (close - 1);
  return {
    x: near * (screen.width / 2 - close * (card.x + card.width / 2)),
    y: near * (screen.height / 2 - close * (card.y + card.height / 2)),
    scale,
  };
}
