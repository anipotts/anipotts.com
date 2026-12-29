import type { TransitionBeforePreparationEvent } from "astro:transitions/client";
type Scene = {
  composition: number;
  viewport: number;
  width: number;
  height: number;
  unit: number;
  crops: string[];
};
type Motion = {
  /** Clock rate of the idle drift. */
  speed: number;
  /** Swell height, as a share of the approved shape. */
  swell: number;
  /** Radians the ribbon travels per px scrolled. */
  push: number;
  /** Entrance duration and the stagger between cards in ms. */
  arrive: number;
  cardDelay: number;
  /** Frame rate while the scroll push coasts; the entrance always gets display
   * frames and the idle drift always draws at 30. */
  activeFps: number;
  /** Page tide drift in px. */
  tide: number;
};
// Below the desktop layout the cards stack into one tall column, so the same
// scroll covers far more of the scene. Phones and tablets get a calmer current.
const DESKTOP: Motion = {
  speed: 1,
  swell: 1,
  push: 0.0009,
  arrive: 1700,
  cardDelay: 90,
  activeFps: 60,
  tide: 16,
};
const COMPACT: Motion = {
  speed: 1,
  swell: 1,
  push: 0.0006,
  arrive: 1300,
  cardDelay: 70,
  activeFps: 30,
  tide: 10,
};
/** Five blues, light to deep. Each ribbon paints this many paths. */
const BLUES = 5;
/** The px of card height one ribbon covers. A taller list gets another. */
const LANE = 420;
/** The furthest a ribbon reaches from its middle line, in ribbon units. */
const REACH = 0.86;
type Point = { x: number; y: number };
type Ribbon = {
  /** Height of the middle line, and the px one ribbon unit covers. */
  y: number;
  unit: number;
  /** The px one unit covers downward, when a row is shorter than it is wide. */
  tall?: number;
  /** Which stretch of water this ribbon is. */
  seed: number;
  from: number;
  to: number;
  /** How open the ribbon is at x, 0 to 1. */
  open?: (x: number) => number;
};
type Box = { x: number; y: number; width: number; height: number };
type Segment = { command: string; values: number[] };
const ARITY: Record<string, number> = { M: 2, L: 2, C: 6, S: 4, V: 1, H: 1 };
const smooth = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};
/** Splits the page tide's authored path data into explicit commands, or null
 * for anything else (relative commands, arcs), which then stays still. */
function parseBand(d: string): Segment[] | null {
  const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g);
  if (!tokens) return null;
  const segments: Segment[] = [];
  let command = "";
  for (let i = 0; i < tokens.length;) {
    if (/[A-Za-z]/.test(tokens[i])) {
      command = tokens[i++];
      if (command === "Z") {
        segments.push({ command, values: [] });
        continue;
      }
      if (!(command in ARITY)) return null;
    } else if (!command || command === "Z") return null;
    const arity = ARITY[command];
    const values = tokens.slice(i, i + arity).map(Number);
    if (values.length < arity || !values.every(Number.isFinite)) return null;
    i += arity;
    segments.push({ command, values });
    // Further pairs after a move are lines.
    if (command === "M") command = "L";
  }
  return segments;
}
/** The segments with every point raised by `lift(x)`. Vertical and horizontal
 * lines become plain lines, since their ends no longer share a coordinate. */
function displaced(segments: Segment[], lift: (x: number) => number) {
  const n = (value: number) => value.toFixed(1);
  let x = 0,
    y = 0,
    d = "";
  for (const { command, values } of segments) {
    if (command === "Z") {
      d += "Z";
      continue;
    }
    const axis = command === "V" || command === "H";
    if (command === "V") y = values[0];
    if (command === "H") x = values[0];
    const points = axis ? [x, y] : values;
    d += axis ? "L" : command;
    for (let k = 0; k < points.length; k += 2)
      d += `${k ? " " : ""}${n(points[k])} ${n(points[k + 1] + lift(points[k]))}`;
    x = points[points.length - 2];
    y = points[points.length - 1];
  }
  return d;
}
const pageCurrents = new Map<string, Scene>();
/** Live values for the tweaks panel. Production code never writes them. */
export const currentTuning = { desktop: DESKTOP, compact: COMPACT };
let replayEntrance = false;
let phase = 0;
let wakeStart = -Infinity;
let direction = 1;

// The crest crosses the page behind the content. On a route change the
// ribbons first narrow into it, then open on the other side of the cut.
let wakeElapsed = Infinity;
const EXIT = 260;
let departure: TransitionBeforePreparationEvent | undefined;
let enteringRoute = false;
let outgoingHeight = 0;
export function wakeCurrent(backward: boolean) {
  direction = backward ? -1 : 1;
  wakeStart = performance.now();
  enteringRoute = false;
}
export function departCurrent(event: TransitionBeforePreparationEvent) {
  wakeCurrent(event.direction === "back");
  departure = event;
  outgoingHeight =
    window.scrollY === 0
      ? (document.querySelector(".page-current svg")?.getBoundingClientRect()
          .height ?? 0)
      : 0;
  const loader = event.loader;
  const exit = new Promise<void>((resolve) => setTimeout(resolve, EXIT));
  event.loader = async () => {
    await Promise.all([loader(), exit]);
  };
  event.signal.addEventListener(
    "abort",
    () => {
      if (departure === event) departure = undefined;
    },
    { once: true },
  );
}
function prepareCurrent() {
  // The dedicated article and admin morphs capture a still scene.
  if (!departure) pauseSharedCurrents();
}
function handoffCurrent() {
  enteringRoute = !!departure;
  if (!departure) return;
  departure = undefined;
  // Page heights differ. Match the outgoing horizon before easing into
  // the new depth. The artwork stays clipped behind the page throughout.
  const art = document.querySelector(".page-current svg");
  if (
    art &&
    outgoingHeight &&
    !window.scrollY &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    const height = art.getBoundingClientRect().height;
    if (height && height !== outgoingHeight) {
      art.animate(
        [
          {
            transformOrigin: "top",
            transform: `scaleY(${outgoingHeight / height})`,
          },
          { transformOrigin: "top", transform: "scaleY(1)" },
        ],
        { duration: 760, easing: "cubic-bezier(.33,0,.18,1)" },
      );
    }
  }
  wakeStart = performance.now() - EXIT;
}
function wake(x: number, delay: number) {
  const t = (wakeElapsed - delay) / 900;
  if (t <= 0 || t >= 1) return 0;
  const distance = (direction > 0 ? x : 1 - x) - (1.9 * t - 0.45);
  return (
    Math.sin(Math.PI * t) ** 2 *
    (0.45 * Math.exp(-22 * (distance + 0.28) ** 2) -
      Math.exp(-18 * distance ** 2))
  );
}
// The client router reports how it arrived; the first document reports it
// through the navigation timing entry.
let routerNavigation: string | undefined;
function noteNavigation(event: Event) {
  routerNavigation = (event as Event & { navigationType?: string })
    .navigationType;
}
function freshArrival() {
  if (routerNavigation) return false;
  const entry = performance.getEntriesByType("navigation")[0] as
    PerformanceNavigationTiming | undefined;
  return !entry || entry.type === "navigate" || entry.type === "prerender";
}
// One document-space composition, cropped by each card. No per-card animation
// clocks. The page tide behind the content drifts on the same clock.
export function mountSharedCurrents() {
  const hosts = [
    ...document.querySelectorAll<HTMLElement>(
      // Main is inert while a writing transition runs, and still needs its
      // cards. The transition's copy of the old page sits outside body.
      "body main [data-shared-current]",
    ),
  ];
  const bandArt = document.querySelector<SVGSVGElement>(
    "body > .page-current svg",
  );
  // The authored shape stays on the path, so a remount or a still frame
  // starts from the original art.
  const bands = (bandArt ? [...bandArt.querySelectorAll("path")] : []).flatMap(
    (path) => {
      const source =
        path.getAttribute("data-source") ?? path.getAttribute("d") ?? "";
      path.setAttribute("data-source", source);
      const segments = parseBand(source);
      return segments ? [{ path, source, segments }] : [];
    },
  );
  if (!hosts.length && !bands.length) return () => {};
  // Choose once per page mount; scrolling, resizing, and theme changes retain it.
  const key = location.pathname;
  const previous = pageCurrents.get(key);
  // A route keeps its composition across reloads as well as client navigation.
  let seed = 2166136261;
  for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  const composition = ((seed >>> 0) / 4294967296) * Math.PI * 2;
  const state = {
    coverage: 1,
    composition: previous?.composition ?? composition,
  };
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const compact = matchMedia("(max-width: 1023px)");
  const motion = () => (compact.matches ? COMPACT : DESKTOP);
  const visible = new Set<HTMLElement>();
  const IDLE = 1000 / 30;
  // The page bands move a few px a second at low opacity, so 15 frames is
  // smooth, and a page with no card in view only wakes that often.
  const BANDS = 1000 / 15;
  let w = 1,
    h = 1,
    unit = 330,
    lanes: { y: number; tall: number }[] = [],
    time = phase,
    timer: ReturnType<typeof setTimeout> | undefined,
    frame = 0,
    last = 0;
  let cadence = 0;
  const svgs = hosts.map((host) => host.querySelector("svg")!);
  const paths = svgs.map((svg) => [...svg.querySelectorAll("path")]);
  const local = hosts.map((host) => host.hasAttribute("data-local-current"));
  // A writing row's own crop is unseen: only the article morph reads it, after
  // the scene has paused and drawn everything once.
  const quiet = hosts.map((host) => host.hasAttribute("data-quiet-current"));
  // Each card's visible part of the scene.
  const crops: Box[] = hosts.map(() => ({ x: 0, y: 0, width: 0, height: 0 }));
  // Ribbons arrive once on initial entry. Reloads,
  // history traversal, returning routes and the writing morph start settled.
  const pour =
    !media.matches &&
    (replayEntrance ||
      (!previous &&
        freshArrival() &&
        !document.documentElement?.hasAttribute("data-writing-transition")));
  replayEntrance = false;
  const entered = new Map<HTMLElement, number>();
  // Scrolling carries the ribbon along, eased so the current coasts to rest.
  const pushed = () => (hosts.length ? window.scrollY * motion().push : 0);
  let flow = 0;
  // One decimal is finer than a device pixel at these sizes and cuts the string
  // each frame rewrites by about a fifth.
  const n = (value: number) => value.toFixed(1);
  function curve(points: { x: number; y: number }[], move = true) {
    let d = move ? `M${n(points[0].x)} ${n(points[0].y)}` : "";
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[Math.max(0, i - 1)],
        b = points[i],
        c = points[i + 1],
        z = points[Math.min(points.length - 1, i + 2)];
      d += `C${n(b.x + (c.x - a.x) / 6)} ${n(b.y + (c.y - a.y) / 6)} ${n(c.x - (z.x - b.x) / 6)} ${n(c.y - (z.y - b.y) / 6)} ${n(c.x)} ${n(c.y)}`;
    }
    return d;
  }
  /** One ribbon as five filled paths, light to deep. Its two edges trade
   * places where it turns over, and the widest path keeps a sliver open there
   * so the current never breaks. */
  function ribbon({ y, unit, tall = unit, seed, from, to, open }: Ribbon) {
    const step = unit * (open ? 0.12 : 0.22);
    const s = seed + state.composition;
    // Water moving faster stands a little taller.
    const height =
      1.15 *
      motion().swell *
      (1 + 0.22 * Math.min(1, Math.abs(pushed() - flow) * 1.5));
    const tops: Point[][] = Array.from({ length: BLUES }, () => []);
    const bottoms: Point[][] = Array.from({ length: BLUES }, () => []);
    for (let i = 0, end = Math.ceil((to - from) / step); i <= end; i++) {
      const x = from + i * step;
      const p = x / unit;
      const swell =
        0.27 * Math.sin(p * 1.15 - time * 0.16 + s + flow) +
        0.12 * Math.sin(p * 2.2 - time * 0.23 + s * 2.3 + flow * 1.4) +
        0.035 * Math.sin(p * 4.3 - time * 0.31 + s * 3.7);
      const turn = Math.sin(p * 0.85 - time * 0.09 + s * 1.7 + flow * 0.5);
      const flat = Math.abs(turn);
      const across = Math.max(0, Math.min(1, x / w));
      const progress = direction > 0 ? across : 1 - across;
      const crest = media.matches ? 0 : wake(across, 80);
      const extent = media.matches
        ? 1
        : departure
          ? 1 - smooth((wakeElapsed / EXIT) * 1.55 - 0.55 * progress)
          : enteringRoute
            ? smooth((wakeElapsed - EXIT) / 440 - 0.55 * progress)
            : 1 - 0.68 * Math.abs(crest);
      const width = tall * (open ? open(x) : 1) * extent;
      const half = 0.34 * width * turn * (0.35 + 0.65 * flat * (3 - 2 * flat));
      const sliver = 0.045 * width * (1 - flat) ** 2;
      const lift = crest * Math.min(32, tall * 0.16);
      const middle = y + swell * height * tall + lift;
      const at = (offset: number) => ({ x, y: middle + offset });
      tops[0].push(at(-Math.abs(half) - sliver));
      bottoms[0].push(at(Math.abs(half) + sliver));
      for (let blue = 1; blue < BLUES; blue++) {
        const fold =
          0.4 * blue -
          1 +
          0.11 * Math.sin(p * 1.5 + blue * 1.7 + s - time * 0.13);
        tops[blue].push(at(half * fold));
        bottoms[blue].push(at(half));
      }
    }
    return tops.map((top, blue) => outline(top, bottoms[blue]));
  }
  function outline(top: Point[], bottom: Point[]) {
    const reverse = [...bottom].reverse();
    return (
      curve(top) +
      `L${n(reverse[0].x)} ${n(reverse[0].y)}` +
      curve(reverse, false) +
      "Z"
    );
  }
  /** The ribbons that cross a card, top to bottom: at most `room` of them, the
   * nearest to its middle first. A card between two still gets the nearest, so
   * the article morph always has a shape to grow from. */
  function crossing(crop: Box, room: number) {
    const middle = crop.y + crop.height / 2;
    const near = lanes
      .map(({ y, tall }, index) => ({
        index,
        away: Math.abs(y - middle),
        meets:
          y + REACH * tall > crop.y && y - REACH * tall < crop.y + crop.height,
      }))
      .sort((a, b) => a.away - b.away);
    const met = near.filter(({ meets }) => meets);
    return (met.length ? met : near.slice(0, 1))
      .slice(0, room)
      .map(({ index }) => index)
      .sort((a, b) => a - b);
  }
  /** One lane of ribbon for each row of cards, sized to the row, so every card
   * carries the current however the page wraps. A tall list gets several. */
  function laned() {
    const rows: Box[] = [];
    crops.forEach((crop, i) => {
      if (local[i] || quiet[i]) return;
      const row = rows.find(({ y }) => Math.abs(y - crop.y) < 8);
      if (row) row.height = Math.max(row.height, crop.height);
      else rows.push({ ...crop });
    });
    // A page whose only surfaces are quiet still owes the article its waves.
    if (!rows.length) rows.push(...crops.filter((_, i) => !local[i]));
    return rows
      .sort((a, b) => a.y - b.y)
      .flatMap(({ y, height }) => {
        const count = Math.max(1, Math.round(height / LANE));
        const each = height / count;
        const centre = count > 1 ? 0.5 : 0.42;
        return Array.from({ length: count }, (_, i) => ({
          y: y + (i + centre) * each,
          tall: Math.min(unit, each * 1.2),
        }));
      });
  }
  const placed = (index: number) => ({
    ...lanes[index],
    unit,
    seed: index * 2.4,
    from: -0.1 * w,
    to: 1.1 * w,
  });
  /** A short wide card gets one ribbon of its own, sized to it. */
  const own = (crop: Box): Ribbon => ({
    y: crop.height / 2,
    unit: crop.height * 1.4,
    seed: 0,
    from: -0.1 * crop.width,
    to: 1.1 * crop.width,
  });
  /** How far a card's ribbon has arrived, 0 to 1, or null once settled. */
  function arriving(index: number, now: number) {
    if (!pour || quiet[index]) return null;
    const start = entered.get(hosts[index]);
    if (start === -Infinity) return null;
    if (start === undefined) return 0;
    const t = (now - start) / motion().arrive;
    if (t >= 1) {
      entered.set(hosts[index], -Infinity);
      return null;
    }
    return 1 - (1 - Math.max(0, t)) ** 3;
  }
  // Only entrances that have started count; a card waiting below the fold
  // holds its unopened shape without asking for frames.
  function pouring(now: number) {
    return hosts.some((host, i) => {
      const start = entered.get(host);
      return (
        visible.has(host) &&
        start !== undefined &&
        start !== -Infinity &&
        arriving(i, now) !== null
      );
    });
  }

  // The page tide stretches one 1440 by 1000 artwork over the whole page.
  const page = { scale: 1, width: 1440 };
  function measureBands() {
    if (!bandArt) return;
    const box = bandArt.getBoundingClientRect();
    page.width = (1440 * window.innerWidth) / box.width;
    page.scale = bandArt.clientHeight / 1000 || 1;
  }
  let bandsSince: number | undefined,
    bandsDrawn = -Infinity;
  /** A slow drift on the cards' clock, applied to each horizon of the tide. */
  function drawBands(now: number) {
    if (
      !bands.length ||
      (now - wakeStart >= 1100 && now - bandsDrawn < BANDS - 2)
    )
      return;
    bandsDrawn = now;
    bandsSince ??= now;
    // Ease in from the authored shapes instead of jumping to the swell.
    const ramp = routerNavigation ? 1 : Math.min(1, (now - bandsSince) / 2500);
    const tune = motion();
    const gain = (smooth(ramp) * tune.tide) / page.scale;
    bands.forEach(({ path, segments }, band) =>
      path.setAttribute(
        "d",
        displaced(segments, (x) => {
          const i = x / 288;
          return (
            (Math.sin(time * 0.24 + i * 0.8 + band * 2.4) +
              0.35 * Math.sin(time * 0.16 - i * 0.61 + band)) *
              gain +
            wake(x / page.width, band * 45) * ((tune.tide * 3) / page.scale)
          );
        }),
      ),
    );
  }
  function stillBands() {
    bandsSince = undefined;
    bandsDrawn = -Infinity;
    bands.forEach(({ path, source }) => path.setAttribute("d", source));
  }

  function draw(all = false, now = performance.now()) {
    wakeElapsed = departure ? Math.min(EXIT, now - wakeStart) : now - wakeStart;
    const shared = new Map<number, string[]>();
    hosts.forEach((host, index) => {
      // Offscreen crops keep their last shape until they scroll back in.
      if (!all && (quiet[index] || !visible.has(host))) return;
      // Until the page is measured, keep the shape the HTML came with.
      if (!local[index] && !lanes.length) return;
      const crop = crops[index];
      const arrived = arriving(index, now);
      // The ribbon runs in from the left edge of each card, opening as it goes.
      // It is written into the path data rather than a transform or a clip, so
      // the writing morph captures exactly what is on screen.
      const open =
        arrived === null
          ? undefined
          : (x: number) =>
              smooth((arrived * 1.45 - (x - crop.x) / crop.width) / 0.45);
      const entering = open && {
        from: crop.x - 0.12 * unit,
        to: crop.x + crop.width + 0.12 * unit,
        open,
      };
      const ribbons = local[index]
        ? [ribbon({ ...own(crop), open })]
        : crossing(crop, paths[index].length / BLUES).map((k) => {
            if (entering) return ribbon({ ...placed(k), ...entering });
            const drawn = shared.get(k) ?? ribbon(placed(k));
            shared.set(k, drawn);
            return drawn;
          });
      const shapes = ribbons.flat();
      paths[index].forEach((path, i) =>
        path.setAttribute("d", shapes[i] ?? ""),
      );
      host.dataset.motionTime = time.toFixed(4);
      host.dataset.currentReady = "true";
    });
  }
  let layout = "";
  function resize() {
    if (document.documentElement?.hasAttribute("data-writing-transition"))
      return;
    measureBands();
    if (!hosts.length) return;
    const boxes = hosts.map((host) => host.getBoundingClientRect());
    const left = Math.min(...boxes.map((b) => b.left));
    const top = Math.min(...boxes.map((b) => b.top));
    const nextLayout = boxes
      .map(
        (box) =>
          `${box.left - left},${box.top - top},${box.width},${box.height}`,
      )
      .join(";");
    if (nextLayout === layout) return;
    layout = nextLayout;
    w = Math.max(...boxes.map((b) => b.right)) - left;
    h = Math.max(...boxes.map((b) => b.bottom)) - top;
    unit = Math.min(720, Math.max(330, w * 0.76));
    boxes.forEach((box, i) => {
      const { width, height } = box;
      crops[i] = local[i]
        ? { x: 0, y: 0, width, height }
        : { x: box.left - left, y: box.top - top, width, height };
      const { x, y } = crops[i];
      svgs[i].setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
    });
    lanes = laned();
    // A new layout can change the push rate; keep the current where it is.
    flow = pushed();
    draw(true);
  }
  // Idle swell wakes once per drawn frame instead of once per display frame;
  // it moves a few px a second, so 30 frames is smooth. The entrance asks for
  // display frames while it lasts, and so does the scroll push on desktop.
  let interval = IDLE;
  const moved = () => Math.abs(pushed() - flow) > 1e-3;
  function schedule(now = performance.now()) {
    // Page bands do not consume scroll push. Snap hidden cards so their return
    // starts at the current scroll position without an offscreen coast.
    if (!visible.size) flow = pushed();
    const fps =
      now - wakeStart < 1100 || (visible.size && pouring(now))
        ? 60
        : visible.size && moved()
          ? motion().activeFps
          : 30;
    const idle = visible.size ? IDLE : BANDS;
    interval = fps > 30 ? 1000 / fps : idle;
    if (fps > 30) frame = requestAnimationFrame(tick);
    else timer = setTimeout(tick, Math.max(0, last + idle - now));
  }
  // Cards only count while in view; the page bands are always on screen.
  const running = () =>
    !media.matches &&
    !document.hidden &&
    (visible.size > 0 || bands.length > 0);
  function stop() {
    if (timer !== undefined) clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    timer = undefined;
    frame = 0;
  }
  function tick() {
    timer = undefined;
    frame = 0;
    if (!running()) return;
    const now = performance.now();
    // Hold the destination artwork at the captured phase until its overlay
    // hands back to the real card. Do not accumulate the paused time.
    if (document.documentElement?.hasAttribute("data-writing-transition")) {
      last = now;
      cadence = now;
      schedule(now);
      return;
    }
    // High-refresh displays still draw at the requested rate, not every RAF.
    if (now - cadence < interval - 0.5) {
      schedule(now);
      return;
    }
    const dt = Math.min(now - last, 100) * 0.001;
    time += dt * motion().speed;
    flow += (pushed() - flow) * (1 - Math.exp(-dt * 3.2));
    last = now;
    // Keep the fractional RAF remainder so 90/144 Hz screens average 60 fps.
    cadence +=
      Math.max(1, Math.floor((now - cadence + 0.5) / interval)) * interval;
    draw(false, now);
    drawBands(now);
    schedule(now);
  }
  function sync() {
    stop();
    if (media.matches) stillBands();
    if (running()) {
      last = performance.now();
      cadence = last;
      schedule(last);
    }
  }
  // Leave the idle wait as soon as scrolling starts. The clock keeps its last
  // frame, so a burst of small scrolls can never hold the drawing back.
  function scrolled() {
    if (!visible.size) {
      flow = pushed();
      return;
    }
    if (timer !== undefined && motion().activeFps > 30 && moved()) {
      stop();
      schedule();
    }
  }
  const intersection = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target as HTMLElement);
        else visible.delete(entry.target as HTMLElement);
      }
      draw();
      sync();
    },
    { rootMargin: "100px" },
  );
  // The entrance starts when a card is actually in view, not in the margin.
  const arrival = pour
    ? new IntersectionObserver(
        (entries) => {
          const now = performance.now();
          let delay = 0;
          for (const entry of entries) {
            const host = entry.target as HTMLElement;
            if (!entry.isIntersecting || entered.has(host)) continue;
            entered.set(host, now + delay);
            delay += motion().cardDelay;
            arrival?.unobserve(host);
          }
          sync();
        },
        { rootMargin: "0px 0px -6% 0px" },
      )
    : undefined;
  const observer = new ResizeObserver(resize);
  hosts.forEach((host) => {
    observer.observe(host);
    intersection.observe(host);
    arrival?.observe(host);
  });
  const main = document.querySelector("main");
  if (main) observer.observe(main);
  if (bandArt) observer.observe(bandArt);
  function motionPreferenceChanged() {
    if (media.matches) {
      stop();
      arrival?.disconnect();
      hosts.forEach((host) => entered.set(host, -Infinity));
      draw(true);
      stillBands();
    } else sync();
  }
  media.addEventListener("change", motionPreferenceChanged);
  compact.addEventListener("change", resize);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("scroll", scrolled, { passive: true });
  window.addEventListener("resize", resize);
  document.addEventListener("writing:transition-end", resize);
  document.addEventListener("astro:page-load", resize);
  measureBands();
  // Restore the known layout before painting. Incoming styles can briefly
  // report fallback font metrics during the document swap.
  if (
    previous &&
    previous.viewport === window.innerWidth &&
    previous.crops.length === svgs.length
  ) {
    w = previous.width;
    h = previous.height;
    unit = previous.unit;
    flow = pushed();
    previous.crops.forEach((crop, i) => {
      svgs[i].setAttribute("viewBox", crop);
      const [x, y, width, height] = crop.split(" ").map(Number);
      crops[i] = { x, y, width, height };
    });
    lanes = laned();
    draw(true);
  } else resize();
  // Page bands have no observer to start the loop, so start it here.
  sync();
  return () => {
    // Settle any entrance, then let offscreen cards catch up before capture,
    // preserving one shared phase.
    hosts.forEach((host) => entered.set(host, -Infinity));
    draw(true);
    phase = time;
    pageCurrents.set(key, {
      composition: state.composition,
      viewport: window.innerWidth,
      width: w,
      height: h,
      unit,
      crops: svgs.map((svg) => svg.getAttribute("viewBox")!),
    });
    if (pageCurrents.size > 40)
      pageCurrents.delete(pageCurrents.keys().next().value!);
    stop();
    observer.disconnect();
    intersection.disconnect();
    arrival?.disconnect();
    media.removeEventListener("change", motionPreferenceChanged);
    compact.removeEventListener("change", resize);
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("scroll", scrolled);
    window.removeEventListener("resize", resize);
    document.removeEventListener("writing:transition-end", resize);
    document.removeEventListener("astro:page-load", resize);
  };
}

// One controller per real document body. Both page-load and the transition
// handoff may request initialization; neither should remount a live scene.
let activeBody: HTMLElement | undefined;
let stopScene: (() => void) | undefined;
export function pauseSharedCurrents() {
  stopScene?.();
  stopScene = undefined;
  activeBody = undefined;
}
export function refreshSharedCurrents() {
  if (activeBody === document.body) return;
  handoffCurrent();
  pauseSharedCurrents();
  const body = document.body;
  activeBody = body;
  // Measure once the type has settled, before revealing the first real crop.
  void document.fonts.ready.then(() => {
    if (activeBody !== body || document.body !== body || stopScene) return;
    stopScene = mountSharedCurrents();
  });
}
/** Tweaks panel: forget this route's scene and let it arrive again. */
export function replaySharedCurrents() {
  pauseSharedCurrents();
  pageCurrents.delete(location.pathname);
  replayEntrance = true;
  refreshSharedCurrents();
}
// Wires the scene to the client router once per document; Shell calls it on
// every page, since the page bands appear on pages without cards.
let installed = false;
export function installSharedCurrents() {
  if (installed) return;
  installed = true;
  document.addEventListener("astro:before-preparation", noteNavigation);
  document.addEventListener("astro:before-preparation", prepareCurrent);
  document.addEventListener("astro:after-swap", refreshSharedCurrents);
  document.addEventListener("astro:page-load", refreshSharedCurrents);
  refreshSharedCurrents();
}
function uninstallSharedCurrents() {
  document.removeEventListener("astro:before-preparation", noteNavigation);
  document.removeEventListener("astro:before-preparation", prepareCurrent);
  document.removeEventListener("astro:after-swap", refreshSharedCurrents);
  document.removeEventListener("astro:page-load", refreshSharedCurrents);
  pauseSharedCurrents();
  installed = false;
}
if (import.meta.hot) import.meta.hot.dispose(uninstallSharedCurrents);
