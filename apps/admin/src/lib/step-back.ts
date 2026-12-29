import { cameraAt, type Area } from "@anipotts/brand/step";

const FRAMES = 40;
const OUT = 900;
const IN = 560;
const soft = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const part = (t: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (t - from) / (to - from)));

const areaOf = (el: Element): Area => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x, y, width, height };
};
const view = (card: Area, t: number) =>
  cameraAt(card, { width: innerWidth, height: innerHeight }, t);

/** Moves the whole page as one picture between the card up close and at rest. */
function moveCamera(card: Area, duration: number, at: (t: number) => number) {
  document.documentElement.toggleAttribute("data-stepping", true);
  return document.body.animate(
    Array.from({ length: FRAMES + 1 }, (_, i) => {
      const { x, y, scale } = view(card, at(i / FRAMES));
      return {
        transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(5)})`,
      };
    }),
    { duration, fill: "both" },
  );
}
const stand = () => document.documentElement.removeAttribute("data-stepping");

/** Arrives from the site: the page pulls back from the card, and the site's
 * words shrink into the card's first two lines on the way. Does nothing unless
 * the first paint was the card's blue (lib/site-tide.ts). */
export function stepOut(el: HTMLElement | null): void {
  const root = document.documentElement;
  const words = document.querySelector<HTMLElement>(".step-words");
  if (root.dataset.fromSite !== "step") return;
  root.removeAttribute("data-from-site");
  if (!el || !("animate" in el)) return words?.remove();
  const card = areaOf(el);
  // Measured before anything moves.
  const lines = [".next-step-who", ".next-step-title"].map((name) => {
    const line = el.querySelector(name);
    return line && { line, target: areaOf(line) };
  });
  const moving = [moveCamera(card, OUT, soft)];
  // The card's own words arrive as the site's reach them.
  for (const piece of el.children)
    moving.push(
      piece.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, {}], {
        duration: OUT * 0.8,
        fill: "backwards",
      }),
    );
  [...(words?.children ?? [])].forEach((word, index) => {
    const found = lines[index];
    if (!found) return;
    const { line, target } = found;
    const style = getComputedStyle(line);
    const size = parseFloat(style.fontSize);
    const middle = target.y + (parseFloat(style.lineHeight) || size) / 2;
    const own = getComputedStyle(word);
    const from = {
      x: parseFloat(own.left),
      y: parseFloat(own.top),
      size: parseFloat(own.fontSize),
    };
    moving.push(
      word.animate(
        Array.from({ length: FRAMES + 1 }, (_, i) => {
          const { x, y, scale } = view(card, soft(i / FRAMES));
          // The words reach their line before the card is at rest.
          const t = soft(part(i / FRAMES, 0, 0.72));
          const near = 1 - t;
          const dx = (x + target.x * scale - from.x) * t;
          const dy = (y + middle * scale - from.y) * t;
          const zoom = near + ((size * scale) / from.size) * t;
          return {
            transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${zoom.toFixed(4)}) translateY(-50%)`,
            opacity: 1 - part(i / FRAMES, 0.5, 0.7),
          };
        }),
        { duration: OUT, fill: "both" },
      ),
    );
  });
  const end = () => {
    for (const animation of moving) animation.cancel();
    words?.remove();
    stand();
  };
  moving[0]!.finished.then(end, end);
}

/** Leaves for the site: the view moves in until the card's blue is the whole
 * screen. Null when the card is not on screen. The card's words stay here;
 * nothing private crosses to the site. */
export function stepIn(
  el: Element,
): { duration: number; undo: () => void } | null {
  const card = areaOf(el);
  if (!card.width || card.y + card.height < 80 || card.y > innerHeight - 80)
    return null;
  const moving = [
    moveCamera(card, IN, (t) => 1 - soft(t)),
    ...[...el.children].map((piece) =>
      piece.animate([{}, { opacity: 0 }], {
        duration: IN * 0.45,
        fill: "both",
      }),
    ),
  ];
  return {
    duration: IN,
    undo() {
      for (const animation of moving) animation.cancel();
      stand();
    },
  };
}
