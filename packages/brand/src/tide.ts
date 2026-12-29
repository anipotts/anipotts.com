/**
 * The tide: one body of water that carries a screen to the next one. The site
 * and admin share it for three moves.
 *
 * - `turnTide`: light and dark. Night comes down, day rises.
 * - `rideCurrent`: one public page to another. Forward runs left, back right.
 * - `wellUp`: a project card and its page. The water wells up from under the
 *   cover until it is the page, and runs back under the cover on return.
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
/** Between two blues: up to the light and down again. */
const SURGE = ["#3f78d6", "#6d9aec", "#98bdf8", "#6d9aec", "#3f78d6"];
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
const frames = (wave: Wave, path: (time: number) => string) =>
  Array.from({ length: FRAMES + 1 }, (_, i) => ({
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

/** Plays one wave over a running browser transition: the new page is uncovered
 * at the last edge and the bands fill the way up to it. */
function play(host: HTMLElement, wave: Wave): Animation[] {
  const root = document.documentElement;
  const options = { duration: total(wave), fill: "both" } as const;
  // On phones the picture also covers the space behind the browser's bars, so
  // it is taller than the page and the page sits lower inside it.
  const picture = parseFloat(
    getComputedStyle(root, "::view-transition-group(root)").height,
  );
  const top = Math.max(0, (picture || innerHeight) - innerHeight);
  const box = view();
  const moving = [...host.children].map((band, index) =>
    band.animate(
      frames(wave, (time) =>
        waterPath(
          wave.flow,
          box,
          wave.shape,
          rising(wave, index, time),
          rising(wave, 5, time),
        ),
      ),
      options,
    ),
  );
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
  return moving;
}

/** Holds a transition whose page change happens in its callback, and starts the
 * water once the pictures are ready. Call it before the change; `mount` puts
 * the water on the new page. */
function carry(
  transition: () => ViewTransition,
  colors: string[],
  mark: "tide" | "cover",
  value: string,
  start: (host: HTMLElement) => Animation[],
  apply?: () => void,
): { mount: () => void } {
  const root = document.documentElement;
  const host = water(colors);
  let moving: Animation[] = [];
  let live: ViewTransition | undefined;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    if (settle === end) settle = undefined;
    apply?.();
    live?.skipTransition();
    for (const animation of moving) animation.cancel();
    host.remove();
    if (!settle) delete root.dataset[mark];
  };
  settle = end;
  const mount = () => {
    if (ended) return;
    root.dataset[mark] = value;
    root.append(host);
  };
  live = transition();
  live.ready.then(
    () => {
      if (!ended) moving = start(host);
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
    "tide",
    wave.flow,
    (host) => play(host, wave),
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

/** Carries a client-side page change that `transition` already holds. Call the
 * returned function once the new page is in the document. */
export function rideCurrent(
  transition: ViewTransition,
  back: boolean,
  dark: boolean,
): () => void {
  settleTide();
  const flow = back ? "right" : "left";
  const wave: Wave = {
    flow,
    shape: shaped({ amp: 60, lean: 110, phase: 1 }, flow),
    duration: 480,
    gap: 34,
  };
  return carry(
    () => transition,
    dark ? DARK : LIGHT,
    "tide",
    flow,
    (host) => play(host, wave),
  ).mount;
}

export type Area = { x: number; y: number; width: number; height: number };
const SIDE = 20;
const CORNER = 14;
const mixArea = (a: Area, b: Area, t: number): Area => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  width: a.width + (b.width - a.width) * t,
  height: a.height + (b.height - a.height) * t,
});
const grown = (a: Area, by: number): Area => ({
  x: a.x - by,
  y: a.y - by,
  width: a.width + 2 * by,
  height: a.height + 2 * by,
});

/** A rounded box whose outline swells. Always the same number of points, so
 * two outlines blend into each other. */
export function outline(
  area: Area,
  radius: number,
  swell: number,
  phase: number,
): string {
  const { x, y, width, height } = area;
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const points: string[] = [];
  const corners = [
    [x + width - r, y + r, -90],
    [x + width - r, y + height - r, 0],
    [x + r, y + height - r, 90],
    [x + r, y + r, 180],
  ] as const;
  corners.forEach(([cx, cy, from], corner) => {
    const [nx, ny] = corners[(corner + 1) % 4]!;
    for (let i = 0; i <= CORNER; i++) {
      const angle = ((from + (i * 90) / CORNER) * Math.PI) / 180;
      points.push(place(cx, cy, Math.cos(angle), Math.sin(angle)));
    }
    const out = ((from + 90) * Math.PI) / 180;
    for (let i = 1; i < SIDE; i++)
      points.push(
        place(
          cx + ((nx - cx) * i) / SIDE,
          cy + ((ny - cy) * i) / SIDE,
          Math.cos(out),
          Math.sin(out),
        ),
      );
  });
  function place(cx: number, cy: number, dx: number, dy: number) {
    // The swell follows the place on the screen, so it runs round corners.
    const lift =
      swell *
      (Math.sin(cx * 0.011 + cy * 0.008 + phase) +
        0.45 * Math.sin(cy * 0.019 - cx * 0.006 + phase * 1.7));
    return `${(cx + dx * (r + lift)).toFixed(1)} ${(cy + dy * (r + lift)).toFixed(1)}`;
  }
  return `M${points.join("L")}Z`;
}

const soft = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Water that wells up from under a cover. At `level` 0 it is exactly behind
 * the cover, at 1 it is past every edge of the screen, and between the two it
 * is a pool with a moving shore. */
export function pool(
  cover: Area,
  screen: Area,
  { level, phase }: Edge,
  radius = 0,
): string {
  const spread = Math.sin(Math.PI * level);
  const area = mixArea(cover, grown(screen, 60), level);
  const amp = Math.max(0.4, Math.min(1, screen.width / 1100)) * 46;
  return outline(
    area,
    radius + spread * Math.min(area.width, area.height) * 0.42,
    spread * amp,
    phase,
  );
}

export type CoverPlaces = {
  /** The cover in its card, where the water starts and ends. */
  cover: Area;
  radius: number;
};

const WELL = { duration: 530, gap: 34 };
export const COVER_TIME = WELL.duration + 5 * WELL.gap;
/** Opens a card into its page around the cover, or folds the page back under
 * it. `measure` runs once both pages have been drawn. The caller names the
 * cover, icon and title, and the browser carries those between places. */
export function wellUp(
  transition: ViewTransition,
  back: boolean,
  dark: boolean,
  measure: () => CoverPlaces,
): () => void {
  settleTide();
  return carry(
    () => transition,
    dark ? DARK : LIGHT,
    "cover",
    back ? "close" : "open",
    (host) => {
      const root = document.documentElement;
      const { cover, radius } = measure();
      // On phones the picture also covers the space behind the browser's bars.
      const picture = parseFloat(
        getComputedStyle(root, "::view-transition-group(root)").height,
      );
      const top = Math.max(0, (picture || innerHeight) - innerHeight);
      const screen = { x: 0, y: 0, width: innerWidth, height: innerHeight };
      /** Shore `index` of six. The last one is the page's own. */
      const shore = (index: number, time: number): Edge => {
        const wait = (back ? 5 - index : index) * WELL.gap;
        const run = Math.max(0, Math.min(1, (time - wait) / WELL.duration));
        return {
          level: back ? 1 - soft(run) : soft(run),
          phase: index * 0.45 + time * 0.004,
        };
      };
      const steps = (path: (time: number) => string) =>
        Array.from({ length: FRAMES + 1 }, (_, i) => ({
          clipPath: `path(evenodd, "${path((i / FRAMES) * COVER_TIME)}")`,
        }));
      const options = { duration: COVER_TIME, fill: "both" } as const;
      const moving = [...host.children].map((band, index) =>
        band.animate(
          steps(
            (time) =>
              pool(cover, screen, shore(index, time), radius) +
              pool(cover, screen, shore(5, time), radius),
          ),
          options,
        ),
      );
      moving.push(
        root.animate(
          steps((time) =>
            pool(
              { ...cover, y: cover.y + top },
              { ...screen, height: screen.height + top },
              shore(5, time),
              radius,
            ),
          ),
          {
            ...options,
            pseudoElement: `::view-transition-${back ? "old" : "new"}(root)`,
          },
        ),
      );
      const start = document.timeline.currentTime;
      for (const animation of moving) animation.startTime = start;
      // The browser starts its own pieces a few frames later, more on a slow
      // device. The cover and the water have to leave together.
      for (const animation of document.getAnimations()) {
        const { effect } = animation;
        if (
          effect instanceof KeyframeEffect &&
          effect.pseudoElement?.startsWith("::view-transition")
        )
          animation.startTime = start;
      }
      return moving;
    },
  ).mount;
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

const bandsTo = (dark: boolean, ground?: string) =>
  ground ? [...SURGE, ground] : [...(dark ? DARK : LIGHT), adminGround(dark)];

let flooded: HTMLElement | undefined;
/** Raises the water until the screen is one plain colour, admin's unless told,
 * and leaves it up. `above` stays dry. Resolves just before it is full, when
 * the browser can start to leave. */
export function flood(
  dark: boolean,
  ground?: string,
  above: HTMLElement[] = [],
): Promise<void> {
  settleTide();
  flooded?.remove();
  const wave = tideWave(120);
  const host = water(bandsTo(dark, ground));
  const bands = [...host.children];
  host.append(...above);
  flooded = host;
  document.documentElement.append(host);
  const box = view();
  bands.forEach((band, index) =>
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
 * left covered. `above` stands clear of it until it has gone. */
export function drain(
  dark: boolean,
  ground?: string,
  above: HTMLElement[] = [],
): void {
  settleTide();
  flooded?.remove();
  flooded = undefined;
  if (still()) return;
  const wave = tideWave(-120);
  const host = water(bandsTo(dark, ground));
  const bands = [...host.children];
  host.append(...above);
  document.documentElement.append(host);
  const box = view();
  const moving = bands.map((band, index) =>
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
 * which way the visitor went, or `step` and where the site's own words stood,
 * and the first paint there clears it. */
export function leaveMark(to: "admin" | "site" | "step", words?: unknown) {
  const host = location.hostname;
  const domain =
    host === "anipotts.com" || host.endsWith(".anipotts.com")
      ? "; Domain=anipotts.com"
      : "";
  try {
    document.cookie = `ap-tide=${to}${words ? `.${encodeURIComponent(JSON.stringify(words))}` : ""}; Path=/; Max-Age=15; SameSite=Lax${domain}${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {
    /* Without cookies the far side simply appears. */
  }
}
