import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { STEP_GROUND, cameraAt } from "../../brand/src/step.ts";

const card = { x: 240, y: 93, width: 493, height: 380 };

test("up close the card covers the screen, and the page ends at rest", () => {
  for (const [width, height] of [
    [1024, 700],
    [1280, 800],
    [2560, 1300],
  ]) {
    const near = cameraAt(card, { width, height }, 0);
    // The round corners of the card stay past the edges.
    const margin = 27;
    assert.ok(near.x + near.scale * card.x <= -margin);
    assert.ok(near.y + near.scale * card.y <= -margin);
    assert.ok(near.x + near.scale * (card.x + card.width) >= width + margin);
    assert.ok(near.y + near.scale * (card.y + card.height) >= height + margin);
    const rest = cameraAt(card, { width, height }, 1);
    assert.equal(rest.scale, 1);
    assert.ok(Math.abs(rest.x) + Math.abs(rest.y) < 0.001);
  }
});

test("both sides hand over on the same blue", () => {
  const read = (path) =>
    readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
  const { light, dark } = STEP_GROUND;
  assert.ok(
    read("apps/admin/src/themes/next-step.css").includes(
      `light-dark(${light}, ${dark})`,
    ),
  );
  const shell = read("packages/site/src/layouts/Shell.astro");
  assert.ok(shell.includes(light) && shell.includes(dark));
});
