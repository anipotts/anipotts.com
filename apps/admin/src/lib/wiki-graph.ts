import {
  WIKI_KIND_LIST,
  type WikiKind,
  type WikiSummary,
} from "./private-reader-wiki";

export type WikiNode = {
  slug: string;
  title: string;
  kind: WikiKind;
  /** Articles that link here, and that this one links to. */
  backlinks: number;
  links: number;
};
export type WikiGraph = {
  nodes: WikiNode[];
  /** Pairs of node indexes, one for each pair of linked articles. */
  edges: (readonly [number, number])[];
  neighbors: ReadonlySet<number>[];
  at: ReadonlyMap<string, number>;
};

export function wikiGraph(articles: readonly WikiSummary[]): WikiGraph {
  const at = new Map(articles.map(({ slug }, index) => [slug, index]));
  const nodes: WikiNode[] = articles.map(({ slug, title, kind }) => ({
    slug,
    title,
    kind,
    backlinks: 0,
    links: 0,
  }));
  const neighbors = nodes.map(() => new Set<number>());
  const edges: [number, number][] = [];
  articles.forEach((article, from) => {
    for (const slug of new Set(article.links)) {
      const to = at.get(slug);
      // A link to itself, to no article or to a covered one is not drawn.
      if (to === undefined || to === from) continue;
      nodes[from]!.links += 1;
      nodes[to]!.backlinks += 1;
      if (neighbors[from]!.has(to)) continue;
      neighbors[from]!.add(to);
      neighbors[to]!.add(from);
      edges.push([from, to]);
    }
  });
  return { nodes, edges, neighbors, at };
}

/** The articles within `steps` links of one, in either direction. */
export function wikiNeighborhood(
  graph: WikiGraph,
  center: number,
  steps: number,
): Set<number> {
  const found = new Set([center]);
  let edge = [center];
  for (let step = 0; step < steps; step++) {
    const next: number[] = [];
    for (const from of edge)
      for (const to of graph.neighbors[from]!)
        if (!found.has(to)) {
          found.add(to);
          next.push(to);
        }
    edge = next;
  }
  return found;
}

/** The part of a graph that `keep` names. Nodes keep their whole counts. */
export function wikiSubgraph(
  graph: WikiGraph,
  keep: ReadonlySet<number>,
): WikiGraph {
  const order = [...keep].sort((a, b) => a - b);
  const moved = new Map(order.map((old, index) => [old, index]));
  const nodes = order.map((old) => graph.nodes[old]!);
  return {
    nodes,
    edges: graph.edges.flatMap(([a, b]) =>
      keep.has(a) && keep.has(b) ? [[moved.get(a)!, moved.get(b)!]] : [],
    ),
    neighbors: order.map(
      (old) =>
        new Set(
          [...graph.neighbors[old]!].flatMap((near) => moved.get(near) ?? []),
        ),
    ),
    at: new Map(nodes.map(({ slug }, index) => [slug, index])),
  };
}

export const wikiNodeRadius = (backlinks: number) =>
  4 + Math.min(20, Math.sqrt(backlinks) * 2.6);

export type WikiLayout = {
  x: Float64Array;
  y: Float64Array;
  r: Float64Array;
  /** Falls to 0 as the layout settles. */
  alpha: number;
  tick(): void;
};

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * A force layout: links pull, nodes push apart, and each kind leans to its
 * own side, so the whole reads as regions. It has no randomness: the same
 * articles settle in the same places. `from` starts it where nodes already
 * stand; `aspect` is the shape to fill, width over height.
 */
export function wikiLayout(
  graph: WikiGraph,
  from?: (slug: string) => { x: number; y: number } | undefined,
  aspect = 1,
): WikiLayout {
  const { nodes, edges, neighbors } = graph;
  const count = nodes.length;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const vx = new Float64Array(count);
  const vy = new Float64Array(count);
  const r = Float64Array.from(nodes, (node) => wikiNodeRadius(node.backlinks));
  const homeX = new Float64Array(count);
  const homeY = new Float64Array(count);
  const spread = 24 * Math.sqrt(count);
  const kinds = WIKI_KIND_LIST.filter((kind) =>
    nodes.some((node) => node.kind === kind),
  );
  const placed = new Map<WikiKind, number>();
  nodes.forEach((node, index) => {
    const angle =
      (kinds.indexOf(node.kind) / kinds.length) * Math.PI * 2 - Math.PI / 2;
    const lean = kinds.length > 1 ? spread : 0;
    homeX[index] = Math.cos(angle) * lean * aspect;
    homeY[index] = Math.sin(angle) * lean;
    const nth = placed.get(node.kind) ?? 0;
    placed.set(node.kind, nth + 1);
    const known = from?.(node.slug);
    x[index] =
      known?.x ??
      homeX[index]! + Math.cos(nth * GOLDEN) * 14 * Math.sqrt(nth + 0.5);
    y[index] =
      known?.y ??
      homeY[index]! + Math.sin(nth * GOLDEN) * 14 * Math.sqrt(nth + 0.5);
  });
  const layout: WikiLayout = {
    x,
    y,
    r,
    alpha: count > 1 ? 1 : 0,
    tick() {
      const { alpha } = layout;
      if (!alpha) return;
      for (const [a, b] of edges) {
        const few = Math.min(neighbors[a]!.size, neighbors[b]!.size);
        // Links across kinds pull less, or the regions would run together.
        const near = nodes[a]!.kind === nodes[b]!.kind ? 1 : 0.45;
        const dx = x[b]! + vx[b]! - x[a]! - vx[a]!;
        const dy = y[b]! + vy[b]! - y[a]! - vy[a]!;
        const length = Math.hypot(dx, dy) || 0.01;
        const rest = 46 + r[a]! + r[b]!;
        // A hub's many links would crush its neighbors into one ball.
        const pull =
          (((length - rest) / length) * alpha * 0.55 * near) / (few + 1);
        const share =
          neighbors[a]!.size / (neighbors[a]!.size + neighbors[b]!.size);
        vx[b]! -= dx * pull * share;
        vy[b]! -= dy * pull * share;
        vx[a]! += dx * pull * (1 - share);
        vy[a]! += dy * pull * (1 - share);
      }
      for (let a = 0; a < count; a++) {
        vx[a]! += (homeX[a]! - x[a]!) * 0.045 * alpha;
        vy[a]! += (homeY[a]! - y[a]!) * 0.045 * alpha;
        for (let b = a + 1; b < count; b++) {
          let dx = x[b]! - x[a]!;
          let dy = y[b]! - y[a]!;
          let square = dx * dx + dy * dy;
          if (square > 360_000) continue;
          if (square < 0.01) {
            // Two nodes on one spot need some way to part.
            dx = 0.1 * ((a % 3) - 1 || 1);
            dy = 0.1 * ((b % 3) - 1 || 1);
            square = 0.02;
          }
          const weight = (190 * alpha) / Math.max(square, 60);
          const pushA = weight * (0.6 + r[b]! / 9);
          const pushB = weight * (0.6 + r[a]! / 9);
          vx[a]! -= dx * pushA;
          vy[a]! -= dy * pushA;
          vx[b]! += dx * pushB;
          vy[b]! += dy * pushB;
          const room = r[a]! + r[b]! + 5;
          if (square < room * room) {
            const length = Math.sqrt(square);
            const part = ((room - length) / length) * 0.35;
            vx[a]! -= dx * part;
            vy[a]! -= dy * part;
            vx[b]! += dx * part;
            vy[b]! += dy * part;
          }
        }
      }
      for (let a = 0; a < count; a++) {
        vx[a]! *= 0.62;
        vy[a]! *= 0.62;
        x[a]! += vx[a]!;
        y[a]! += vy[a]!;
      }
      layout.alpha = alpha * 0.982;
      if (layout.alpha < 0.006) layout.alpha = 0;
    },
  };
  return layout;
}

/** Runs a layout to rest. */
export function settleWikiLayout(layout: WikiLayout): WikiLayout {
  while (layout.alpha) layout.tick();
  return layout;
}
