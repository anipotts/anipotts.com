import {
  WIKI_KIND_LIST,
  WIKI_KINDS,
  type WikiKind,
} from "../../lib/private-reader-wiki";
import {
  settleWikiLayout,
  wikiLayout,
  type WikiGraph,
  type WikiLayout,
} from "../../lib/wiki-graph";

type Point = { x: number; y: number };
/** `k` is the scale; `x` and `y` are the layout point at the canvas center. */
type Camera = { x: number; y: number; k: number };
type Paint = {
  kinds: Record<WikiKind, string>;
  glow: Record<WikiKind, HTMLCanvasElement>;
  surface: string;
  text: string;
  quiet: string;
  dark: boolean;
  serif: string;
};
export type MapPlaces = ReadonlyMap<string, Point>;
export type MapEvents = {
  /** The node under the pointer, and where it stands on the canvas. */
  hover: (slug: string | null, at: Point) => void;
  open: (slug: string) => void;
  select: (slug: string | null) => void;
  /** The layout of a whole graph came to rest. */
  settled: (places: MapPlaces) => void;
};

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 5;
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

const center = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / (points.length || 1),
  y: points.reduce((sum, { y }) => sum + y, 0) / (points.length || 1),
});

/**
 * Draws the link map on a canvas. Frames run only while something moves: the
 * layout settling, the camera traveling or a highlight fading.
 */
export class MapScene {
  private graph: WikiGraph | null = null;
  private layout: WikiLayout | null = null;
  private paint: Paint | null = null;
  private readonly context: CanvasRenderingContext2D | null;
  private width = 0;
  private height = 0;
  private camera: Camera = { x: 0, y: 0, k: 0.5 };
  private target: Camera | null = null;
  /** Frame the whole map until someone moves it. */
  private fits = true;
  private whole = true;
  private frame = 0;
  private hovered = -1;
  private selected: string | null = null;
  /** What the highlight is about, kept while it fades out. */
  private focus = -1;
  private fade = 0;
  private shown: ReadonlySet<WikiKind> = new Set();
  private biggest: number[] = [];
  /** Canvas that a panel covers. */
  private covered = { left: 0, bottom: 0 };
  private widths = new Map<string, number>();
  private pointers = new Map<number, Point>();
  private traveled = 0;
  private pinch = 0;
  private readonly cleanup: (() => void)[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly still: boolean,
    private readonly events: MapEvents,
  ) {
    this.context = canvas.getContext("2d");
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      handle: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, handle, options);
      this.cleanup.push(() => canvas.removeEventListener(type, handle));
    };
    on("pointerdown", (event) => this.down(event));
    on("pointermove", (event) => this.move(event));
    on("pointerup", (event) => this.up(event, true));
    on("pointercancel", (event) => this.up(event, false));
    on("pointerleave", () => this.hover(-1));
    on("wheel", (event) => this.wheel(event), { passive: false });
    const resize = new ResizeObserver(() => this.resize());
    resize.observe(canvas);
    const theme = matchMedia("(prefers-color-scheme: dark)");
    const repaint = () => {
      this.paint = null;
      this.wake();
    };
    theme.addEventListener("change", repaint);
    const root = new MutationObserver(repaint);
    root.observe(document.documentElement, { attributes: true });
    this.cleanup.push(
      () => resize.disconnect(),
      () => theme.removeEventListener("change", repaint),
      () => root.disconnect(),
      () => cancelAnimationFrame(this.frame),
    );
    void document.fonts?.ready.then(() => {
      this.widths.clear();
      this.wake();
    });
  }

  destroy() {
    for (const undo of this.cleanup) undo();
    this.graph = null;
  }

  /** `known` places nodes that already stood somewhere. */
  setGraph(graph: WikiGraph, known?: MapPlaces, whole = true) {
    const before = new Map<string, Point>(known);
    if (!whole) for (const [slug, at] of this.places()) before.set(slug, at);
    this.graph = graph;
    this.whole = whole;
    const { clientWidth, clientHeight } = this.canvas;
    this.layout = wikiLayout(
      graph,
      (slug) => before.get(slug),
      // As wide as the canvas, within reason: a phone's map stands up.
      clientHeight ? clamp((clientWidth / clientHeight) ** 1.5, 0.6, 2.4) : 1,
    );
    const missing = graph.nodes.filter(({ slug }) => !before.has(slug)).length;
    if (whole && before.size) this.layout.alpha = missing ? 0.35 : 0;
    else if (!before.size) for (let i = 0; i < 30; i++) this.layout.tick();
    if (this.still) settleWikiLayout(this.layout);
    this.biggest = graph.nodes
      .map((_, index) => index)
      .sort((a, b) => graph.nodes[b]!.backlinks - graph.nodes[a]!.backlinks);
    this.hovered = -1;
    this.focus = -1;
    this.fade = 0;
    this.fits = true;
    if (whole && !this.layout.alpha) this.events.settled(this.places());
    this.fit();
  }

  setKinds(kinds: ReadonlySet<WikiKind>) {
    if (kinds === this.shown) return;
    this.shown = kinds;
    this.fit();
  }

  cover(left: number, bottom: number) {
    this.covered = { left, bottom };
  }

  select(slug: string | null, travel = false) {
    this.selected = slug;
    const at = slug === null ? undefined : this.graph?.at.get(slug);
    if (travel && at !== undefined && this.layout) {
      this.fits = false;
      const k = Math.max(this.camera.k, 1.1);
      this.travel({
        x: this.layout.x[at]! - this.covered.left / 2 / k,
        y: this.layout.y[at]! + this.covered.bottom / 2 / k,
        k,
      });
    }
    this.wake();
  }

  /** The whole map in view. */
  fit() {
    this.fits = true;
    const camera = this.frameAll();
    if (camera) this.travel(camera);
    this.wake();
  }

  zoom(by: number) {
    this.fits = false;
    const from = this.target ?? this.camera;
    this.travel({ ...from, k: clamp(from.k * by, MIN_ZOOM, MAX_ZOOM) });
  }

  pan(x: number, y: number) {
    this.fits = false;
    const from = this.target ?? this.camera;
    this.travel({ ...from, x: from.x + x / from.k, y: from.y + y / from.k });
  }

  private places(): Map<string, Point> {
    const { graph, layout } = this;
    if (!graph || !layout) return new Map();
    return new Map(
      graph.nodes.map(({ slug }, i) => [
        slug,
        { x: layout.x[i]!, y: layout.y[i]! },
      ]),
    );
  }

  private visible(index: number) {
    return !this.shown.size || this.shown.has(this.graph!.nodes[index]!.kind);
  }

  private travel(camera: Camera) {
    if (this.still || !this.width) {
      this.camera = camera;
      this.target = null;
    } else this.target = camera;
    this.wake();
  }

  private frameAll(): Camera | null {
    const { layout, graph, width, height } = this;
    if (!layout || !graph?.nodes.length || !width) return null;
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < graph.nodes.length; i++) {
      if (!this.visible(i)) continue;
      const r = layout.r[i]!;
      left = Math.min(left, layout.x[i]! - r);
      right = Math.max(right, layout.x[i]! + r);
      top = Math.min(top, layout.y[i]! - r);
      bottom = Math.max(bottom, layout.y[i]! + r);
    }
    const room = width < 600 ? 20 : 44;
    // The kinds' names stand outside the nodes.
    const names = this.named() ? 64 : 0;
    if (left > right) return null;
    const { covered } = this;
    const k = clamp(
      Math.min(
        (width - covered.left - (room + names) * 2) / (right - left || 1),
        (height - covered.bottom - room * 2 - names * 0.4) /
          (bottom - top || 1),
      ),
      MIN_ZOOM,
      1.6,
    );
    return {
      x: (left + right) / 2 - covered.left / 2 / k,
      y: (top + bottom) / 2 + covered.bottom / 2 / k,
      k,
    };
  }

  private resize() {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const first = !this.width;
    this.width = clientWidth;
    this.height = clientHeight;
    this.canvas.width = Math.round(clientWidth * ratio);
    this.canvas.height = Math.round(clientHeight * ratio);
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (first || this.fits) {
      this.camera = this.frameAll() ?? this.camera;
      this.target = null;
    }
    // A resized canvas is blank, so it is drawn before the browser paints.
    this.draw();
    this.wake();
  }

  private wake() {
    this.frame ||= requestAnimationFrame(() => this.step());
  }

  private step() {
    this.frame = 0;
    const { layout, graph } = this;
    if (!layout || !graph || !this.width) return;
    let moving = false;
    if (layout.alpha) {
      layout.tick();
      layout.tick();
      if (this.fits) {
        const next = this.frameAll();
        if (next) this.target = next;
      }
      if (layout.alpha) moving = true;
      else if (this.whole) this.events.settled(this.places());
    }
    if (this.target) {
      const { camera, target } = this;
      const pace = 0.16;
      camera.x += (target.x - camera.x) * pace;
      camera.y += (target.y - camera.y) * pace;
      camera.k *= (target.k / camera.k) ** pace;
      const far =
        Math.hypot(target.x - camera.x, target.y - camera.y) * camera.k;
      if (far < 0.3 && Math.abs(target.k / camera.k - 1) < 0.002) {
        this.camera = { ...target };
        this.target = null;
      }
      moving = true;
    }
    const chosen =
      this.selected === null ? -1 : (graph.at.get(this.selected) ?? -1);
    const active = this.hovered >= 0 ? this.hovered : chosen;
    if (active >= 0) this.focus = active;
    const goal = active >= 0 ? 1 : 0;
    if (this.fade !== goal) {
      const next = this.fade + (goal - this.fade) * 0.22;
      this.fade = this.still || Math.abs(goal - next) < 0.02 ? goal : next;
      moving = true;
    }
    this.draw();
    if (moving) this.wake();
  }

  private screen(index: number): Point {
    const { camera, layout, width, height } = this;
    return {
      x: (layout!.x[index]! - camera.x) * camera.k + width / 2,
      y: (layout!.y[index]! - camera.y) * camera.k + height / 2,
    };
  }

  private radius(index: number) {
    // Nodes grow slower than the space between them, so zooming in opens it.
    return Math.max(2.2, this.layout!.r[index]! * this.camera.k ** 0.8 * 0.92);
  }

  private colors(): Paint {
    if (this.paint) return this.paint;
    const probe = document.createElement("span");
    this.canvas.after(probe);
    const resolve = (value: string) => {
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    const kinds = {} as Paint["kinds"];
    const glow = {} as Paint["glow"];
    for (const kind of WIKI_KIND_LIST) {
      const color = resolve(`var(--wiki-kind-${kind})`);
      kinds[kind] = color;
      const sprite = document.createElement("canvas");
      sprite.width = sprite.height = 128;
      const brush = sprite.getContext("2d");
      if (brush) {
        const light = brush.createRadialGradient(64, 64, 8, 64, 64, 64);
        light.addColorStop(0, color);
        light.addColorStop(
          1,
          color.replace("rgb(", "rgba(").replace(")", ", 0)"),
        );
        brush.fillStyle = light;
        brush.fillRect(0, 0, 128, 128);
      }
      glow[kind] = sprite;
    }
    const surface = resolve("var(--color-background-surface)");
    const red = Number(/\d+/.exec(surface)?.[0] ?? 255);
    this.paint = {
      kinds,
      glow,
      surface,
      text: resolve("var(--color-text-primary)"),
      quiet: resolve("var(--color-text-secondary)"),
      dark: red < 128,
      serif:
        getComputedStyle(probe).getPropertyValue("--wiki-serif") || "serif",
    };
    probe.remove();
    return this.paint;
  }

  private draw() {
    const { context: pen, graph, layout, width, height } = this;
    if (!pen || !graph || !layout || !width) return;
    const paint = this.colors();
    const count = graph.nodes.length;
    const at = Array.from({ length: count }, (_, i) => this.screen(i));
    const { focus, fade } = this;
    const near = focus >= 0 && fade > 0 ? graph.neighbors[focus]! : null;
    const lit = (index: number) => !near || index === focus || near.has(index);
    pen.clearRect(0, 0, width, height);

    const bend = (a: Point, b: Point) => {
      pen.moveTo(a.x, a.y);
      pen.quadraticCurveTo(
        (a.x + b.x) / 2 + (b.y - a.y) * 0.09,
        (a.y + b.y) / 2 - (b.x - a.x) * 0.09,
        b.x,
        b.y,
      );
    };
    // One path for each color keeps thousands of links to a few strokes.
    pen.lineWidth = clamp(this.camera.k, 0.6, 1.2);
    const base = paint.dark ? 0.26 : 0.28;
    // Crossing links add up to light on a dark surface.
    if (paint.dark) pen.globalCompositeOperation = "lighter";
    pen.globalAlpha = base * (1 - fade * 0.78);
    for (const kind of WIKI_KIND_LIST) {
      pen.beginPath();
      for (const [a, b] of graph.edges)
        if (graph.nodes[a]!.kind === kind && this.visible(a) && this.visible(b))
          bend(at[a]!, at[b]!);
      pen.strokeStyle = paint.kinds[kind];
      pen.stroke();
    }
    if (near) {
      pen.globalAlpha = fade * (paint.dark ? 0.75 : 0.8);
      pen.lineWidth = 1.4;
      pen.strokeStyle = paint.kinds[graph.nodes[focus]!.kind];
      pen.beginPath();
      for (const other of near)
        if (this.visible(other)) bend(at[focus]!, at[other]!);
      pen.stroke();
    }

    pen.globalCompositeOperation = "source-over";
    this.regions(pen, paint, at);

    const inView = (index: number, room: number) => {
      const { x, y } = at[index]!;
      return x > -room && y > -room && x < width + room && y < height + room;
    };
    const drawn = this.biggest.filter(
      (index) => this.visible(index) && inView(index, 90),
    );
    for (const index of drawn) {
      const r = this.radius(index);
      if (r < 7) continue;
      const { x, y } = at[index]!;
      pen.globalAlpha =
        (paint.dark ? 0.3 : 0.16) * (lit(index) ? 1 : 1 - fade * 0.9);
      const size = r * 5.2;
      pen.drawImage(
        paint.glow[graph.nodes[index]!.kind],
        x - size / 2,
        y - size / 2,
        size,
        size,
      );
    }
    // Small nodes over big ones, or a hub could hide them.
    for (const index of drawn) {
      const { x, y } = at[index]!;
      const r = this.radius(index);
      pen.globalAlpha = 1;
      pen.beginPath();
      pen.arc(x, y, r + 1.5, 0, Math.PI * 2);
      pen.fillStyle = paint.surface;
      pen.fill();
      pen.globalAlpha = lit(index) ? 1 : 1 - fade * 0.8;
      pen.beginPath();
      pen.arc(x, y, r, 0, Math.PI * 2);
      pen.fillStyle = paint.kinds[graph.nodes[index]!.kind];
      pen.fill();
      if (index === focus && fade) {
        pen.globalAlpha = fade;
        pen.lineWidth = 2;
        pen.strokeStyle = paint.text;
        pen.beginPath();
        pen.arc(x, y, r + 4, 0, Math.PI * 2);
        pen.stroke();
      }
    }
    this.label(pen, paint, drawn, at, near);
    pen.globalAlpha = 1;
  }

  /** Each kind's name around the rim, beside the ground it holds. */
  private regions(pen: CanvasRenderingContext2D, paint: Paint, at: Point[]) {
    const { graph, fade, width } = this;
    if (!this.named()) return;
    const drawn = at
      .map((point, index) => ({ ...point, kind: graph!.nodes[index]!.kind }))
      .filter((_, index) => this.visible(index));
    const middle = center(drawn);
    const size = clamp(width / 52, 17, 24);
    pen.textBaseline = "middle";
    pen.font = `italic 500 ${size}px ${paint.serif}`;
    for (const kind of WIKI_KIND_LIST) {
      const own = drawn.filter((point) => point.kind === kind);
      if (own.length < 4) continue;
      const home = center(own);
      const away = Math.hypot(home.x - middle.x, home.y - middle.y) || 1;
      const x = (home.x - middle.x) / away;
      const y = (home.y - middle.y) / away;
      // Past every node on this side, whatever its kind.
      let rim = 0;
      for (const point of drawn) {
        const along = (point.x - middle.x) * x + (point.y - middle.y) * y;
        const beside = (point.x - middle.x) * y - (point.y - middle.y) * x;
        if (Math.abs(beside) < size * 2.5) rim = Math.max(rim, along);
      }
      rim += size * 1.5;
      pen.textAlign = x > 0.35 ? "left" : x < -0.35 ? "right" : "center";
      pen.globalAlpha = 1 - fade * 0.75;
      pen.fillStyle = paint.kinds[kind];
      pen.fillText(
        WIKI_KINDS[kind].label,
        middle.x + x * rim,
        middle.y + y * rim,
      );
    }
  }

  /** Few articles, one kind or one neighborhood make no regions to name, and a phone
   * has no room beside them. */
  private named() {
    return (
      this.whole &&
      this.shown.size !== 1 &&
      this.width >= 600 &&
      this.graph!.nodes.length >= 60
    );
  }

  /** Names, biggest first, each only where it covers no other. */
  private label(
    pen: CanvasRenderingContext2D,
    paint: Paint,
    drawn: number[],
    at: Point[],
    near: ReadonlySet<number> | null,
  ) {
    const graph = this.graph!;
    const { focus, fade } = this;
    const taken: [number, number, number, number][] = [];
    const lights = near && fade > 0.5;
    const order = lights
      ? [
          ...(this.visible(focus) ? [focus] : []),
          ...drawn.filter((index) => index !== focus && near.has(index)),
        ]
      : drawn;
    pen.textAlign = "center";
    pen.textBaseline = "top";
    pen.lineJoin = "round";
    const smallest = this.camera.k > 1.5 ? 0 : 6.2;
    for (const index of order) {
      const r = this.radius(index);
      if (!lights && r < smallest) break;
      const size = Math.round(clamp(9.5 + r * 0.32, 11, 19));
      const { title } = graph.nodes[index]!;
      const text =
        title.length > 34 ? `${title.slice(0, 32).trimEnd()}…` : title;
      const font = `500 ${size}px ${paint.serif}`;
      const key = `${size}|${text}`;
      let wide = this.widths.get(key);
      pen.font = font;
      if (wide === undefined) {
        wide = pen.measureText(text).width;
        this.widths.set(key, wide);
      }
      const { x, y } = at[index]!;
      const top = y + r + 5;
      const box = [
        x - wide / 2 - 5,
        top - 2,
        x + wide / 2 + 5,
        top + size + 3,
      ] as [number, number, number, number];
      if (
        index !== focus &&
        taken.some(
          ([left, up, right, down]) =>
            box[0] < right && box[2] > left && box[1] < down && box[3] > up,
        )
      )
        continue;
      taken.push(box);
      pen.globalAlpha = lights ? fade : 1 - fade * 0.8;
      pen.lineWidth = 4;
      pen.strokeStyle = paint.surface;
      pen.strokeText(text, x, top);
      pen.fillStyle = r > 12 || lights ? paint.text : paint.quiet;
      pen.fillText(text, x, top);
    }
  }

  private find({ x, y }: Point, slack: number): number {
    const { graph } = this;
    if (!graph || !this.layout) return -1;
    let best = -1;
    let closest = Infinity;
    for (let i = 0; i < graph.nodes.length; i++) {
      if (!this.visible(i)) continue;
      const at = this.screen(i);
      const away = Math.hypot(at.x - x, at.y - y) - this.radius(i);
      if (away < slack && away < closest) {
        closest = away;
        best = i;
      }
    }
    return best;
  }

  private hover(index: number) {
    if (index === this.hovered) return;
    this.hovered = index;
    this.canvas.style.cursor = index >= 0 ? "pointer" : "";
    this.events.hover(
      index < 0 ? null : this.graph!.nodes[index]!.slug,
      index < 0 ? { x: 0, y: 0 } : this.screen(index),
    );
    this.wake();
  }

  private point(event: PointerEvent | WheelEvent): Point {
    const box = this.canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private down(event: PointerEvent) {
    if (event.button) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, this.point(event));
    if (this.pointers.size === 1) this.traveled = 0;
    this.pinch = this.span();
  }

  private span() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private move(event: PointerEvent) {
    const now = this.point(event);
    const last = this.pointers.get(event.pointerId);
    if (!last) {
      if (event.pointerType !== "touch") this.hover(this.find(now, 5));
      return;
    }
    this.traveled += Math.hypot(now.x - last.x, now.y - last.y);
    this.pointers.set(event.pointerId, now);
    // A hand is never quite still through a click.
    if (this.traveled < 5) return;
    this.hover(-1);
    this.fits = false;
    this.target = null;
    const share = this.pointers.size;
    this.camera.x -= (now.x - last.x) / this.camera.k / share;
    this.camera.y -= (now.y - last.y) / this.camera.k / share;
    if (share === 2) {
      const span = this.span();
      const [a, b] = [...this.pointers.values()];
      if (this.pinch && span)
        this.zoomAt(
          { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 },
          span / this.pinch,
        );
      this.pinch = span;
    }
    this.canvas.style.cursor = "grabbing";
    this.wake();
  }

  private up(event: PointerEvent, counts: boolean) {
    if (!this.pointers.delete(event.pointerId)) return;
    this.pinch = this.span();
    this.canvas.style.cursor = "";
    if (!counts || this.traveled >= 5 || this.pointers.size) return;
    const touch = event.pointerType === "touch";
    const index = this.find(this.point(event), touch ? 16 : 5);
    const slug = index < 0 ? null : this.graph!.nodes[index]!.slug;
    // A finger cannot hover, so its first tap shows what a node is.
    if (slug && (!touch || slug === this.selected)) this.events.open(slug);
    else this.events.select(slug);
  }

  private wheel(event: WheelEvent) {
    event.preventDefault();
    const lines = event.deltaMode === 1 ? 16 : 1;
    this.hover(-1);
    this.fits = false;
    this.target = null;
    this.zoomAt(
      this.point(event),
      Math.exp(
        -clamp(event.deltaY * lines, -120, 120) *
          (event.ctrlKey ? 0.01 : 0.002),
      ),
    );
    this.wake();
  }

  private zoomAt(point: Point, by: number) {
    const { camera } = this;
    const k = clamp(camera.k * by, MIN_ZOOM, MAX_ZOOM);
    const x = point.x - this.width / 2;
    const y = point.y - this.height / 2;
    camera.x += x / camera.k - x / k;
    camera.y += y / camera.k - y / k;
    camera.k = k;
  }
}

export const mapLabel = (graph: WikiGraph) =>
  `Map of ${graph.nodes.length} articles and ${graph.edges.length} links between them. Kinds: ${WIKI_KIND_LIST.filter(
    (kind) => graph.nodes.some((node) => node.kind === kind),
  )
    .map((kind) => WIKI_KINDS[kind].label)
    .join(", ")}.`;
