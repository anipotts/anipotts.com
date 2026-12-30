/**
 * The tide: one body of water that carries a screen to the next one. The site
 * and admin share it for three moves.
 *
 * - `turnTide`: light and dark. Night comes down, day rises.
 * - `rideCurrent`: one public page to another. Forward runs left, back right.
 * - `flood` and `drain`: between the site and admin. They are two origins, so
 *   no browser transition spans them. The water rises to the other side's
 *   plain colour, the browser goes there, and the far side starts on that
 *   colour. `leaveMark` tells it that the water is up.
 *
 * Only pictures and an overlay move, never the layout. Each move first settles
 * the one before it, so a quick second tap always lands. Reduced motion and
 * hidden tabs get the change with no water.
 */
export type Flow = "up" | "down" | "left" | "right";
type Edge = { level: number; phase: number };
type Shape = { amp: number; lean: number; phase: number };
type Box = { width: number; height: number; top?: number };

const LIGHT = ["#5f8fe8", "#88a7f1", "#98bdf8", "#aed1fb", "#cfe5fd"];
const DARK = ["#2f59bd", "#254aa6", "#1c3b8c", "#152f73", "#112662"];
const NIGHT = ["#2459bd", "#1f4fae", "#1b449b", "#183b88", "#153278"];
const DAY = ["#1f4298", "#2450ae", "#285dc0", "#2b65ca", "#4a86e2"];
const COLUMNS = 24;
const FRAMES = 28;

const ease = (t: number) => {
  const p = Math.max(0, Math.min(1, t));
  return p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2;
};

/** The area behind one moving wave, or between it and a wave that follows.
 * `level` runs from 0, off the near edge, to 1, past the far one. */
export function waterPath(
  flow: Flow,
  box: Box,
  shape: Shape,
  edge: Edge,
  trail?: Edge,
): string {
  const upright = flow === "up" || flow === "down";
  const length = upright ? box.height : box.width;
  const across = upright ? box.width : box.height;
  const flip = flow === "down" || flow === "right";
  const pad = shape.amp * 1.5 + Math.abs(shape.lean);
  const top = box.top ?? 0;
  const curve = ({ level, phase }: Edge) =>
    Array.from({ length: COLUMNS + 1 }, (_, i) => {
      const s = i / COLUMNS;
      const depth =
        length +
        pad -
        level * (length + 2 * pad) +
        Math.sin(s * 5.2 + phase) * shape.amp +
        Math.sin(s * 2.3 + phase * 1.7) * shape.amp * 0.45 -
        shape.lean * (s * 2 - 1);
      return point(s * across, flip ? length - depth : depth);
    });
  const point = (a: number, d: number) =>
    (upright ? [a, d + top] : [d, a + top]).map((n) => n.toFixed(1)).join(" ");
  const far = flip ? -9 : length + 9;
  const back = trail
    ? curve(trail).reverse()
    : // The same number of points either way, so frames always interpolate.
      Array.from({ length: COLUMNS + 1 }, (_, i) =>
        point((1 - i / COLUMNS) * across, far),
      );
  return `path("M${curve(edge).join("L")}L${back.join("L")}Z")`;
}

type Wave = { flow: Flow; shape: Shape; duration: number; gap: number };
const total = (wave: Wave) => wave.duration + 5 * wave.gap;
/** Where edge `index` of six is at `time`. The last edge is the new screen. */
const rising = (wave: Wave, index: number, time: number): Edge => ({
  level: ease((time - index * wave.gap) / wave.duration),
  phase: wave.shape.phase + (index === 5 ? 1.5 : index * 0.28) + time * 0.0016,
});
const falling = (wave: Wave, index: number, time: number): Edge => ({
  level: 1 - ease((time - (5 - index) * wave.gap) / wave.duration),
  phase: wave.shape.phase + index * 0.28 + time * 0.0016,
});
const frames = (wave: Wave, path: (time: number) => string, count = FRAMES) =>
  Array.from({ length: count + 1 }, (_, i) => ({
    clipPath: path((i / FRAMES) * total(wave)),
  }));

/** Phones have less room for the slope and the swell. */
function shaped(shape: Shape, flow: Flow): Shape {
  const across = flow === "up" || flow === "down" ? innerWidth : innerHeight;
  const scale = Math.max(0.4, Math.min(1, across / 1100));
  return { ...shape, amp: shape.amp * scale, lean: shape.lean * scale };
}
const view = (): Box => ({ width: innerWidth, height: innerHeight });

export const still = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ||
  document.hidden ||
  !("animate" in Element.prototype);

let settle: (() => void) | undefined;
/** Ends the water that is moving now, with its change applied. */
export function settleTide() {
  const end = settle;
  settle = undefined;
  end?.();
}

function water(colors: string[]): HTMLElement {
  const host = document.createElement("div");
  host.className = "tide-water";
  host.setAttribute("aria-hidden", "true");
  for (const color of colors) {
    const band = document.createElement("i");
    band.style.background = color;
    host.append(band);
  }
  return host;
}

function moveBands(host: HTMLElement, wave: Wave, box: Box, count: number) {
  return [...host.children].map((band, index) =>
    band.animate(
      frames(
        wave,
        (time) =>
          waterPath(
            wave.flow,
            box,
            wave.shape,
            rising(wave, index, time),
            rising(wave, 5, time),
          ),
        count,
      ),
      { duration: (total(wave) * count) / FRAMES, fill: "both" },
    ),
  );
}

/** Plays one wave over a running browser transition: the new page is uncovered
 * at the last edge and the bands fill the way up to it. */
function play(host: HTMLElement, wave: Wave, elapsed: number): () => void {
  const root = document.documentElement;
  const options = { duration: total(wave), fill: "both" } as const;
  // On phones the picture also covers the space behind the browser's bars, so
  // it is taller than the page and the page sits lower inside it.
  const picture = parseFloat(
    getComputedStyle(root, "::view-transition-group(root)").height,
  );
  const top = Math.max(0, (picture || innerHeight) - innerHeight);
  const box = view();
  if (wave.flow === "left" || wave.flow === "right") {
    // On high-density Chrome displays, independently animated clip paths
    // can lose rectangular tiles for a frame, exposing the old page. Give
    // the transition one clock and paint all six masks in the same update.
    const reveal = "::view-transition-new(root)";
    const sheet = document.createElement("style");
    sheet.textContent = `html[data-tide]${reveal} {}`;
    document.head.append(sheet);
    const mask = (sheet.sheet!.cssRules[0] as CSSStyleRule).style;
    const bands = Array.from(host.querySelectorAll("i"));
    const clock = root.animate([{ opacity: 1 }, { opacity: 1 }], {
      ...options,
      pseudoElement: reveal,
    });
    // The document clock can still point to the last outgoing frame.
    // Start at the held edge and never rewind it during the swap.
    clock.startTime = performance.now() - elapsed;
    let frame = 0;
    function paint() {
      const time = Math.min(
        Math.max(elapsed, Number(clock.currentTime)),
        options.duration,
      );
      const trail = rising(wave, 5, time);
      bands.forEach((band, index) => {
        band.style.clipPath = waterPath(
          wave.flow,
          box,
          wave.shape,
          rising(wave, index, time),
          trail,
        );
      });
      mask.clipPath = waterPath(
        wave.flow,
        { ...box, height: box.height + top },
        wave.shape,
        trail,
      );
      if (time < options.duration) frame = requestAnimationFrame(paint);
    }
    paint();
    return () => {
      cancelAnimationFrame(frame);
      clock.cancel();
      sheet.remove();
    };
  }
  const moving = moveBands(host, wave, box, FRAMES);
  moving.push(
    root.animate(
      frames(wave, (time) =>
        waterPath(
          wave.flow,
          { ...box, height: box.height + top },
          wave.shape,
          rising(wave, 5, time),
        ),
      ),
      { ...options, pseudoElement: "::view-transition-new(root)" },
    ),
  );
  const start = document.timeline.currentTime;
  for (const animation of moving) animation.startTime = start;
  return () => {
    for (const animation of moving) animation.cancel();
  };
}

/** Runs `wave` over a transition whose page change happens in its callback.
 * Call it before the change; `mount` puts the water on the new page. */
function carry(
  transition: () => ViewTransition,
  colors: string[],
  wave: Wave,
  apply?: () => void,
  elapsed = 0,
): { mount: () => void } {
  const root = document.documentElement;
  const host = water(colors);
  let stop: (() => void) | undefined;
  let live: ViewTransition | undefined;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    if (settle === end) settle = undefined;
    apply?.();
    live?.skipTransition();
    stop?.();
    host.remove();
    if (!settle) delete root.dataset.tide;
  };
  settle = end;
  const mount = () => {
    if (ended) return;
    root.dataset.tide = wave.flow;
    root.append(host);
  };
  live = transition();
  live.ready.then(
    () => {
      if (!ended) stop = play(host, wave, elapsed);
    },
    // A newer transition or a hidden tab skips the picture.
    end,
  );
  live.finished.then(end, end);
  return { mount };
}

const TURN: Record<"night" | "day", [string[], Wave]> = {
  night: [
    NIGHT,
    {
      flow: "down",
      shape: { amp: 60, lean: 130, phase: 0.6 },
      duration: 520,
      gap: 38,
    },
  ],
  day: [
    DAY,
    {
      flow: "up",
      shape: { amp: 60, lean: -130, phase: 0.6 },
      duration: 520,
      gap: 38,
    },
  ],
};

/** Changes the theme behind the tide. `apply` always runs, exactly once. */
export function turnTide(dark: boolean, change: () => void): void {
  settleTide();
  if (still()) return change();
  let done = false;
  const apply = () => {
    if (done) return;
    done = true;
    change();
  };
  const [colors, base] = TURN[dark ? "night" : "day"];
  const wave = { ...base, shape: shaped(base.shape, base.flow) };
  if (typeof document.startViewTransition !== "function")
    return cover(colors, wave, apply);
  document.documentElement.dataset.tide = wave.flow;
  let mount = () => {};
  ({ mount } = carry(
    () =>
      document.startViewTransition(() => {
        apply();
        mount();
      }),
    colors,
    wave,
    apply,
  ));
}

/** Browsers with no view transitions: the water covers the screen, the theme
 * changes under it, and the water runs on past the far side. */
function cover(colors: string[], wave: Wave, apply: () => void) {
  const host = water(colors);
  document.documentElement.append(host);
  const box = view();
  const over: Edge = { level: 1.2, phase: 0 };
  const run = (path: (index: number, time: number) => string) =>
    [...host.children].map((band, index) =>
      band.animate(
        frames(wave, (time) => path(index, time)),
        { duration: total(wave) * 0.7, fill: "both" },
      ),
    );
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    if (settle === end) settle = undefined;
    apply();
    host.remove();
  };
  settle = end;
  const finished = (animations: Animation[]) =>
    Promise.all(animations.map((animation) => animation.finished));
  finished(
    run((index, time) =>
      waterPath(wave.flow, box, wave.shape, rising(wave, index, time)),
    ),
  )
    .then(() => {
      if (ended) return;
      apply();
      return finished(
        run((index, time) =>
          waterPath(
            wave.flow,
            box,
            wave.shape,
            over,
            rising(wave, 5 - index, time),
          ),
        ),
      );
    })
    .then(end, end);
}

/** Start the leading edge on the click. The first five gaps belong entirely
 * to the old page. A slow response can hold at the last safe keyframe, but
 * never uncovers a page that hasn't arrived. */
export function rideCurrent(back: boolean, dark: boolean, signal: AbortSignal) {
  settleTide();
  const flow = back ? "right" : "left";
  const colors = dark ? DARK : LIGHT;
  const wave: Wave = {
    flow,
    shape: shaped({ amp: 60, lean: 110, phase: 1 }, flow),
    duration: 480,
    gap: 34,
  };
  const host = water(colors);
  const count = Math.floor((FRAMES * 5 * wave.gap) / total(wave));
  const leading = moveBands(host, wave, view(), count);
  const end = () => {
    signal.removeEventListener("abort", end);
    if (settle === end) settle = undefined;
    host.remove();
    for (const motion of leading) motion.cancel();
  };
  settle = end;
  signal.addEventListener("abort", end, { once: true });
  document.documentElement.append(host);
  const start = document.timeline.currentTime;
  for (const motion of leading) motion.startTime = start;
  return (transition: ViewTransition) => {
    if (settle !== end) return;
    const elapsed = Number(leading[0].currentTime);
    end();
    return carry(() => transition, colors, wave, undefined, elapsed).mount;
  };
}

const tideWave = (lean: number): Wave => ({
  flow: "up",
  shape: shaped({ amp: 70, lean, phase: 0 }, "up"),
  duration: 520,
  gap: 45,
});

/** Admin's plain first colour, before any of its content. Beside the sidebar
 * on wide screens, the page itself on phones. */
export const adminGround = (dark: boolean) =>
  innerWidth >= 1024
    ? dark
      ? "#0d1015"
      : "#f1f4fa"
    : dark
      ? "#090b0e"
      : "#f4f5f7";

let flooded: HTMLElement | undefined;
/** Raises the water until the screen is admin's plain colour, and leaves it
 * up. Resolves just before it is full, when the browser can start to leave. */
export function flood(dark: boolean): Promise<void> {
  settleTide();
  flooded?.remove();
  const wave = tideWave(120);
  const host = water([...(dark ? DARK : LIGHT), adminGround(dark)]);
  flooded = host;
  document.documentElement.append(host);
  const box = view();
  [...host.children].forEach((band, index) =>
    band.animate(
      frames(wave, (time) =>
        waterPath("up", box, wave.shape, rising(wave, index, time)),
      ),
      { duration: total(wave), fill: "both" },
    ),
  );
  return new Promise((resolve) => setTimeout(resolve, total(wave) - 120));
}

/** Lets the water fall away from a screen that `flood`, or the first paint,
 * left covered in admin's colour. */
export function drain(dark: boolean): void {
  settleTide();
  flooded?.remove();
  flooded = undefined;
  if (still()) return;
  const wave = tideWave(-120);
  const host = water([...(dark ? DARK : LIGHT), adminGround(dark)]);
  document.documentElement.append(host);
  const box = view();
  const moving = [...host.children].map((band, index) =>
    band.animate(
      frames(wave, (time) =>
        waterPath("up", box, wave.shape, falling(wave, index, time)),
      ),
      { duration: total(wave), fill: "both" },
    ),
  );
  const end = () => {
    if (settle === end) settle = undefined;
    host.remove();
  };
  settle = end;
  Promise.all(moving.map((animation) => animation.finished)).then(end, end);
}
export const isFlooded = () => Boolean(flooded);

/** A few seconds' note to the other side that the water is up. It says only
 * which way the visitor went, and the first paint there clears it. */
export function leaveMark(to: "admin" | "site") {
  const host = location.hostname;
  const domain =
    host === "anipotts.com" || host.endsWith(".anipotts.com")
      ? "; Domain=anipotts.com"
      : "";
  try {
    document.cookie = `ap-tide=${to}; Path=/; Max-Age=15; SameSite=Lax${domain}${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {
    /* Without cookies the far side simply appears. */
  }
}
