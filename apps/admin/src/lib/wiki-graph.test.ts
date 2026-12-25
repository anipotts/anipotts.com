import { describe, expect, it } from "vitest";
import { WIKI_KIND_LIST, type WikiSummary } from "./private-reader-wiki";
import {
  settleWikiLayout,
  wikiGraph,
  wikiLayout,
  wikiNeighborhood,
  wikiSubgraph,
} from "./wiki-graph";

const article = (slug: string, links: string[], kind = 0): WikiSummary => ({
  slug,
  title: slug,
  kind: WIKI_KIND_LIST[kind % WIKI_KIND_LIST.length]!,
  tier: "open",
  description: "Synthetic",
  aliases: [],
  categories: [],
  words: 1,
  updatedAt: "2026-12-01T00:00:00Z",
  featured: false,
  links,
});

describe("wiki link graph", () => {
  const graph = wikiGraph([
    article("a", ["b", "b", "a", "covered"]),
    article("b", ["a", "c"]),
    article("c", ["d"]),
    article("d", []),
  ]);

  it("draws one edge for a pair and none to itself or a missing article", () => {
    expect(graph.edges).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
    expect(graph.nodes[0]).toMatchObject({ links: 1, backlinks: 1 });
  });

  it("walks links in both directions, and keeps whole counts", () => {
    expect([...wikiNeighborhood(graph, 2, 1)].sort()).toEqual([1, 2, 3]);
    expect(wikiNeighborhood(graph, 0, 2).size).toBe(3);
    const near = wikiSubgraph(graph, new Set([3, 2]));
    expect(near.nodes.map(({ slug }) => slug)).toEqual(["c", "d"]);
    expect(near.edges).toEqual([[0, 1]]);
    expect(near.nodes[0]).toBe(graph.nodes[2]);
  });

  it("settles a full-sized wiki, the same way every time, without overlap", () => {
    const many = wikiGraph(
      Array.from({ length: 280 }, (_, i) =>
        article(
          `n${i}`,
          Array.from({ length: 8 }, (_, j) => `n${(i * (j + 3) + j) % 280}`),
          i,
        ),
      ),
    );
    const one = settleWikiLayout(wikiLayout(many));
    const two = settleWikiLayout(wikiLayout(many));
    expect(one.alpha).toBe(0);
    expect([...one.x]).toEqual([...two.x]);
    expect([...one.x, ...one.y].every(Number.isFinite)).toBe(true);
    let overlaps = 0;
    for (let a = 0; a < 280; a++)
      for (let b = a + 1; b < 280; b++)
        if (
          Math.hypot(one.x[a]! - one.x[b]!, one.y[a]! - one.y[b]!) <
          (one.r[a]! + one.r[b]!) * 0.7
        )
          overlaps += 1;
    expect(overlaps).toBeLessThan(6);
  });
});
