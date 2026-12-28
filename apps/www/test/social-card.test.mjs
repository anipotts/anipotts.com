import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  CARD_PADDING,
  createCardPainter,
} from "../src/lib/social-card/card.mjs";
import { decodePng, silhouette } from "../src/lib/social-card/png.mjs";
import { createCanvas, encodePng } from "../src/lib/social-card/raster.mjs";
import { entryCardPath } from "../../../packages/site/src/lib/social-card/routes.ts";

const read = (path, encoding) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), encoding);
const BRAND = "packages/brand/ap-structural-v0.2.0-candidate.1";
const painter = createCardPainter({
  fontBytes: read(
    `${BRAND}/fonts/APStructuralDisplayBlack-v0.2.0-candidate.1.ttf`,
  ),
  markSvg: read(`${BRAND}/marks/ap-mark-on-dark.svg`, "utf8"),
});
const name = "ani potts";
const logo = decodePng(
  read("apps/www/public/images/brand/chainedchat-logo.png"),
);

const assertCard = (png) => {
  assert.equal(png.readUInt32BE(16), CARD_WIDTH);
  assert.equal(png.readUInt32BE(20), CARD_HEIGHT);
  assert.ok(png.length < 150 * 1024);
};

test("every card is a compact 1200 by 630 PNG", () => {
  assertCard(painter.site({ name }));
  assertCard(painter.entry({ title: "a post", seed: "writing/a-post" }));
  assertCard(painter.entry({ title: "a project", seed: "work/a", logo }));
});

test("opposite corners of the site card have equal optical padding", () => {
  const bounds = painter.siteBounds({ name });
  assert.equal(bounds.left, CARD_PADDING);
  assert.equal(bounds.top, CARD_PADDING);
  assert.equal(bounds.right, CARD_WIDTH - CARD_PADDING);
  assert.equal(bounds.bottom, CARD_HEIGHT - CARD_PADDING);
});

test("a title of any length stays inside the padding, clear of the top row", () => {
  for (const title of [
    "quantercise",
    "gypsy",
    'stop ending your day with "fix the bug"',
    "i built a monitor for my claude code sessions",
    "supercalifragilisticexpialidocious things",
    "a long title that keeps going ".repeat(8),
  ]) {
    const bounds = painter.titleBounds(title);
    assert.ok(Math.abs(bounds.left - CARD_PADDING) < 0.01, title);
    assert.ok(bounds.right <= CARD_WIDTH - CARD_PADDING, title);
    assert.ok(bounds.bottom <= CARD_HEIGHT - CARD_PADDING + 0.5, title);
    assert.ok(bounds.top > CARD_PADDING + 128, title);
  }
});

test("emoji are dropped and letters the face lacks give no title card", () => {
  assert.deepEqual(
    painter.titleBounds("ship it 🚀"),
    painter.titleBounds("ship it"),
  );
  assert.equal(painter.entry({ title: "日本語", seed: "writing/x" }), null);
  assert.equal(painter.entry({ title: "🚀", seed: "writing/x" }), null);
});

test("each card has its own waves", () => {
  const one = painter.entry({ title: "same", seed: "writing/one" });
  const two = painter.entry({ title: "same", seed: "writing/two" });
  assert.ok(!one.equals(two));
});

test("a card's address changes with what it shows", () => {
  const card = { kind: "work", slug: "a", title: "a" };
  const path = entryCardPath(card);
  assert.match(path, /^\/social\/work\/a\.png\?v=[a-z0-9]+$/);
  assert.equal(entryCardPath({ ...card }), path);
  assert.notEqual(entryCardPath({ ...card, title: "b" }), path);
  assert.notEqual(
    entryCardPath({ ...card, logo: { src: "/images/a.png", dark: false } }),
    path,
  );
});

test("the PNG reader returns the pixels that were written", () => {
  const canvas = createCanvas(5, 4, [10, 20, 30]);
  for (let index = 0; index < canvas.pixels.length; index++)
    canvas.pixels[index] = (index * 37) % 256;
  const image = decodePng(encodePng(canvas));
  assert.equal(image.width, 5);
  assert.equal(image.height, 4);
  for (let pixel = 0; pixel < 20; pixel++)
    assert.deepEqual(
      [...image.pixels.subarray(pixel * 4, pixel * 4 + 4)],
      [...canvas.pixels.subarray(pixel * 3, pixel * 3 + 3), 255],
    );
  assert.deepEqual(
    [...silhouette(image).pixels.subarray(0, 4)],
    [0, 0, 0, 255],
  );
});

test("a file that is not a readable PNG gives no logo", () => {
  assert.equal(decodePng(new Uint8Array(40)), null);
  assert.equal(decodePng(new Uint8Array(0)), null);
  const huge = encodePng(createCanvas(2, 2, [0, 0, 0]));
  huge.writeUInt32BE(60000, 16);
  huge.writeUInt32BE(60000, 20);
  assert.equal(decodePng(huge), null);
  // A small file that inflates far past its declared size is refused.
  const bomb = encodePng(createCanvas(2, 2, [0, 0, 0]));
  const body = deflateSync(Buffer.alloc(1_000_000));
  const at = bomb.indexOf("IDAT") - 4;
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  assert.equal(
    decodePng(
      Buffer.concat([
        bomb.subarray(0, at),
        head,
        Buffer.from("IDAT"),
        body,
        Buffer.alloc(4),
        bomb.subarray(-12),
      ]),
    ),
    null,
  );
});

test("every bundled SVG logo has the PNG copy the cards read", () => {
  const folder = new URL("../public/images/brand/", import.meta.url);
  for (const file of readdirSync(folder).filter((f) => f.endsWith(".svg"))) {
    const copy = new URL(`card/${file.replace(".svg", ".png")}`, folder);
    assert.ok(existsSync(copy), `${file} needs images/brand/card/*.png`);
    assert.ok(decodePng(readFileSync(copy)), `${file} copy is unreadable`);
  }
});
