import assert from "node:assert/strict";
import test from "node:test";
import { waterPath } from "../../brand/src/tide.ts";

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
