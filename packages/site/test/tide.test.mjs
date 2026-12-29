import assert from "node:assert/strict";
import test from "node:test";
import { coverEdges, waterPath } from "../../brand/src/tide.ts";

const box = { width: 1280, height: 800 };
const shape = { amp: 60, lean: 110, phase: 1 };
const flows = ["up", "down", "left", "right"];
const points = (path) =>
  path
    .slice(7, -3)
    .split("L")
    .map((pair) => pair.split(" ").map(Number));
/** How far the wave reaches along its flow, from 0 to the screen's length. */
const reach = (flow, level) => {
  const edge = points(waterPath(flow, box, shape, { level, phase: 0.4 })).slice(
    0,
    25,
  );
  const axis = flow === "up" || flow === "down" ? 1 : 0;
  const length = axis ? box.height : box.width;
  const along = edge.map((point) => point[axis]);
  return flow === "up" || flow === "left"
    ? { least: length - Math.max(...along), most: length - Math.min(...along) }
    : { least: Math.min(...along), most: Math.max(...along) };
};

test("the water starts off the screen and ends past all of it", () => {
  for (const flow of flows) {
    const length = flow === "up" || flow === "down" ? box.height : box.width;
    assert.ok(reach(flow, 0).most <= 0, `${flow} shows water before it moves`);
    assert.ok(
      reach(flow, 1).least >= length,
      `${flow} leaves a gap at the end`,
    );
  }
});

test("forward enters from the right and back from the left", () => {
  const xs = (flow) =>
    points(waterPath(flow, box, shape, { level: 0.5, phase: 0 })).map(
      ([x]) => x,
    );
  assert.ok(Math.max(...xs("left")) >= box.width);
  assert.ok(Math.min(...xs("left")) > 0);
  assert.ok(Math.min(...xs("right")) <= 0);
  assert.ok(Math.max(...xs("right")) < box.width);
});

test("night enters from the top and day from the bottom", () => {
  const ys = (flow) =>
    points(waterPath(flow, box, shape, { level: 0.5, phase: 0 })).map(
      ([, y]) => y,
    );
  assert.ok(Math.min(...ys("down")) <= 0 && Math.max(...ys("down")) < 800);
  assert.ok(Math.max(...ys("up")) >= 800 && Math.min(...ys("up")) > 0);
});

test("every frame has the same number of points, so the browser can move between them", () => {
  const counts = new Set();
  for (const flow of flows)
    for (const level of [0, 0.3, 1])
      for (const trail of [undefined, { level: 0.1, phase: 2 }])
        counts.add(
          points(waterPath(flow, box, shape, { level, phase: 1 }, trail))
            .length,
        );
  assert.equal(counts.size, 1);
});

const numbers = (path) => path.match(/-?\d+(?:\.\d+)?/gu).map(Number);
const bounds = (path) => {
  const all = numbers(path);
  const x = all.filter((_, i) => i % 2 === 0);
  const y = all.filter((_, i) => i % 2 === 1);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)].map(
    Math.round,
  );
};

test("a card opens from its own edge and cover until the page fills the screen", () => {
  const places = {
    card: { x: 100, y: 200, width: 400, height: 380 },
    cover: { x: 124, y: 224, width: 352, height: 190 },
    landing: { x: 60, y: 120, width: 900, height: 484 },
    radius: 20,
    paper: "white",
  };
  const screen = { x: 0, y: 0, width: 1000, height: 800 };
  const first = coverEdges(places, screen, 0);
  assert.deepEqual(bounds(first.outer), [100, 200, 500, 580]);
  assert.deepEqual(bounds(first.inner), [124, 224, 476, 414]);
  const last = bounds(coverEdges(places, screen, 1).inner);
  assert.ok(last[0] < 0 && last[1] < 0 && last[2] > 1000 && last[3] > 800);
  const points = numbers(first.outer).length;
  for (let t = 0; t <= 1; t += 0.05)
    for (const edge of Object.values(coverEdges(places, screen, t)))
      assert.equal(numbers(edge).length, points, "frames always blend");
});
