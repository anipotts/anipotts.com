import { flushSync } from "react-dom";

/**
 * Opens or closes rows inside a table or a list at the speed and curve of the
 * sidebar's groups: the rows below travel together while the folding rows are
 * uncovered or covered in place. Elements that can keep their content mounted
 * fold in CSS instead (`.admin-fold` in styles/motion.css).
 *
 * `leaving` names the rows a close takes away. They stay until they are
 * covered, and only then does the update run; the trigger's caret turns at
 * once. So a caller reads `aria-expanded`, not its state, to tell which way a
 * click goes, and updates from the latest state. A change with no such run of rows, such as a comparison showing more
 * lines, moves only the container's height. Without motion the update simply
 * happens.
 */
export function fold(
  container: HTMLElement | null | undefined,
  update: () => void,
  {
    trigger,
    leaving = [],
  }: { trigger?: HTMLElement; leaving?: readonly HTMLElement[] } = {},
): void {
  settleFold();
  if (!container || !canFold(container)) return update();
  const going = leaving.filter((row) => row.isConnected);
  if (going.length) return close(container, update, going, trigger);
  const before = rowsOf(container);
  const height = container.offsetHeight;
  flushSync(update);
  const after = rowsOf(container);
  const known = new Set(before);
  const added = after.filter((row) => !known.has(row));
  const first = after.indexOf(added[0]!);
  // Only one unbroken run of new rows can be uncovered by one moving edge.
  // Any other change just grows or shrinks its container.
  const oneRun =
    before.every((row) => row.isConnected) &&
    added.every((row, index) => after[first + index] === row);
  run(
    container,
    [height, container.offsetHeight],
    oneRun ? added : [],
    "normal",
  );
}

/** A "Show more" button's click: opens or closes the rows past `kept` in the
 * list beside it. */
export function foldRest(
  trigger: HTMLElement,
  kept: number,
  setAll: (all: boolean) => void,
): void {
  const list = trigger.parentElement?.querySelector("ol");
  const open = trigger.getAttribute("aria-expanded") === "true";
  fold(list, () => setAll(!open), {
    trigger,
    leaving: open
      ? ([...(list?.children ?? [])].slice(kept) as HTMLElement[])
      : [],
  });
}

/** Finishes a close still on its way, so the next change starts from it. */
export function settleFold(): void {
  finish?.();
}

let finish: (() => void) | null = null;

function close(
  container: HTMLElement,
  update: () => void,
  leaving: readonly HTMLElement[],
  trigger?: HTMLElement,
) {
  trigger?.setAttribute("aria-expanded", "false");
  const height = container.offsetHeight;
  const depth = bounds(leaving).depth;
  const moving = run(container, [height - depth, height], leaving, "reverse");
  const done = () => {
    if (finish !== done) return;
    finish = null;
    flushSync(update);
    for (const animation of moving) animation.cancel();
  };
  finish = done;
  moving[0]!.finished.then(done, () => {});
}

/** Plays an opening of `rows`, or the same frames backwards for a close. */
function run(
  container: HTMLElement,
  [from, to]: [number, number],
  rows: readonly HTMLElement[],
  direction: "normal" | "reverse",
): Animation[] {
  const style = getComputedStyle(document.documentElement);
  const speed = style.getPropertyValue("--duration-medium").trim();
  const curve = style.getPropertyValue("--ease-standard").trim() || "ease";
  const timing: KeyframeAnimationOptions = {
    duration: parseFloat(speed) * (speed.endsWith("ms") ? 1 : 1000) || 300,
    // Played backwards, the mirrored curve still starts fast and settles.
    easing: direction === "normal" ? curve : mirrored(curve),
    direction,
    fill: "both",
  };
  const moving = [
    container.animate(
      [
        { blockSize: `${from}px`, overflow: "clip" },
        { blockSize: `${to}px`, overflow: "clip" },
      ],
      timing,
    ),
  ];
  if (rows.length) {
    const { top, depth } = bounds(rows);
    const folding = new Set(rows);
    for (const row of rowsOf(container)) {
      const box = row.getBoundingClientRect();
      if (folding.has(row)) {
        // The edge passes this row between these two points of the way.
        const start = clamp((box.top - top) / depth);
        const end = clamp((box.bottom - top) / depth);
        moving.push(
          row.animate(
            [
              { clipPath: "inset(0 0 100% 0)", offset: 0 },
              { clipPath: "inset(0 0 100% 0)", offset: start },
              { clipPath: "inset(0 0 0% 0)", offset: end },
              { clipPath: "inset(0 0 0% 0)", offset: 1 },
            ],
            timing,
          ),
        );
      } else if (box.top >= top + depth - 1 && box.top < innerHeight + depth) {
        moving.push(
          row.animate(
            [{ transform: `translateY(${-depth}px)` }, { transform: "none" }],
            timing,
          ),
        );
      }
    }
  }
  if (direction === "normal")
    for (const animation of moving)
      animation.finished.then(
        () => animation.cancel(),
        () => {},
      );
  return moving;
}

/** A table's rows wherever they sit in it, or a list's own children. */
const rowsOf = (container: HTMLElement): HTMLElement[] => {
  const rows = container.querySelectorAll<HTMLElement>("tr");
  return rows.length ? [...rows] : ([...container.children] as HTMLElement[]);
};

function bounds(rows: readonly HTMLElement[]) {
  const boxes = rows.map((row) => row.getBoundingClientRect());
  const top = Math.min(...boxes.map((box) => box.top));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  return { top, depth: Math.max(1, bottom - top) };
}

const clamp = (part: number) => Math.min(1, Math.max(0, part));

/** The curve that, run backwards, moves the way `curve` does forwards. */
export function mirrored(curve: string): string {
  const points = /^cubic-bezier\(([^)]+)\)$/
    .exec(curve)?.[1]
    ?.split(",")
    .map(Number);
  if (points?.length !== 4 || points.some(Number.isNaN)) return curve;
  const [x1, y1, x2, y2] = points as [number, number, number, number];
  const flip = (value: number) => Number((1 - value).toFixed(4));
  return `cubic-bezier(${flip(x2)}, ${flip(y2)}, ${flip(x1)}, ${flip(y1)})`;
}

function canFold(container: HTMLElement): boolean {
  return (
    typeof container.animate === "function" &&
    document.visibilityState === "visible" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
