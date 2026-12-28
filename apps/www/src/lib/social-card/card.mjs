/** Paints the social cards.
 *
 * One family: the site blue canvas, a restrained pass of the wave geometry the
 * detail pages use, and a top-left monogram. The site card sets the name at
 * bottom right. A post or project card sets its own title at bottom left over
 * its own page's waves, and a project adds its logo tile at top right.
 *
 * The site card is painted at build time and the others in the Worker, so the
 * face and the monogram are passed in and nothing here reads a file.
 */

import { readFont } from "@anipotts/site/lib/social-card/truetype";
import { createCanvas, drawImage, encodePng, fillPolygons } from "./raster.mjs";
import { fitTitle } from "./title.mjs";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

const BLUE = [0x61, 0xab, 0xea];
const WHITE = [0xff, 0xff, 0xff];
// The light-theme writing currents, kept at the same restraint as the page.
const WAVE_LAYERS = [
  { color: [0xb0, 0xd8, 0xf5], alpha: 0.2 },
  { color: [0x3d, 0x80, 0xd4], alpha: 0.16 },
  { color: [0x22, 0x59, 0xbf], alpha: 0.13 },
];

const NUMBER = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)/g;

/** The monogram ships as absolute M, L, H, V, Q and Z path data. */
function flattenMarkPath(data) {
  const tokens = data.match(NUMBER) ?? [];
  const contours = [];
  let points = [];
  let index = 0;
  let command = "";
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const next = () => Number(tokens[index++]);
  const push = (px, py) => {
    points.push({ x: px, y: py });
    x = px;
    y = py;
  };
  while (index < tokens.length) {
    if (/[A-Za-z]/.test(tokens[index])) command = tokens[index++];
    switch (command) {
      case "M": {
        if (points.length > 1) contours.push(points);
        points = [];
        const px = next();
        const py = next();
        push(px, py);
        startX = px;
        startY = py;
        break;
      }
      case "L": {
        const px = next();
        push(px, next());
        break;
      }
      case "H":
        push(next(), y);
        break;
      case "V":
        push(x, next());
        break;
      case "Q": {
        const cx = next();
        const cy = next();
        const px = next();
        const py = next();
        const fromX = x;
        const fromY = y;
        for (let step = 1; step <= 8; step++) {
          const t = step / 8;
          const u = 1 - t;
          push(
            u * u * fromX + 2 * u * t * cx + t * t * px,
            u * u * fromY + 2 * u * t * cy + t * t * py,
          );
        }
        break;
      }
      case "Z":
      case "z":
        push(startX, startY);
        if (points.length > 1) contours.push(points);
        points = [];
        break;
      default:
        throw new Error(`unsupported monogram path command: ${command}`);
    }
  }
  if (points.length > 1) contours.push(points);
  return contours;
}

/** Reads the brand monogram and measures it. */
function markGeometry(svg) {
  const group = svg.match(
    /<g transform="translate\(([-\d.]+),([-\d.]+)\) scale\(([-\d.]+),([-\d.]+)\)"/,
  );
  if (!group) throw new Error("monogram transform not recognised");
  const [, groupX, groupY, scaleX, scaleY] = group.map(Number);
  const polygons = [];
  const paths = svg.matchAll(
    /<path d="([^"]+)"[^>]*transform="translate\(([-\d.]+),([-\d.]+)\)"/g,
  );
  for (const [, data, shiftX, shiftY] of paths)
    for (const contour of flattenMarkPath(data))
      polygons.push(
        contour.map((point) => ({
          x: groupX + (point.x + Number(shiftX)) * scaleX,
          y: groupY + (point.y + Number(shiftY)) * scaleY,
        })),
      );
  if (!polygons.length) throw new Error("monogram has no outlines");
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polygon of polygons)
    for (const point of polygon) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  return {
    polygons,
    minX,
    minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function markPolygons(mark, height, left, top) {
  const scale = height / mark.height;
  return mark.polygons.map((contour) =>
    contour.map((point) => ({
      x: left + (point.x - mark.minX) * scale,
      y: top + (point.y - mark.minY) * scale,
    })),
  );
}

/** The writing page currents, sampled once instead of animated. */
function wavePolygons(seed) {
  let hash = 2166136261;
  for (const character of seed)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  const phase = ((hash >>> 0) / 4294967296) * Math.PI * 2;
  const scaleX = CARD_WIDTH / 1440;
  const scaleY = CARD_HEIGHT / 800;
  return [0, 1, 2].map((layer) => {
    const points = Array.from({ length: 8 }, (_, i) => ({
      x: (-120 + i * 240) * scaleX,
      y:
        (350 +
          layer * 82 +
          Math.sin(i * 0.78 + phase) * 92 +
          Math.cos(i * 1.24 + phase) * 35) *
        scaleY,
    }));
    const polygon = [
      { x: -160, y: -160 },
      { x: CARD_WIDTH + 160, y: -160 },
      { x: CARD_WIDTH + 160, y: points[points.length - 1].y },
    ];
    const reverse = [...points].reverse();
    for (let i = 0; i < reverse.length - 1; i++) {
      const a = reverse[Math.max(0, i - 1)];
      const b = reverse[i];
      const c = reverse[i + 1];
      const d = reverse[Math.min(reverse.length - 1, i + 2)];
      const x1 = b.x + (c.x - a.x) / 6;
      const y1 = b.y + (c.y - a.y) / 6;
      const x2 = c.x - (d.x - b.x) / 6;
      const y2 = c.y - (d.y - b.y) / 6;
      for (let step = 1; step <= 12; step++) {
        const t = step / 12;
        const u = 1 - t;
        polygon.push({
          x:
            u * u * u * b.x +
            3 * u * u * t * x1 +
            3 * u * t * t * x2 +
            t * t * t * c.x,
          y:
            u * u * u * b.y +
            3 * u * u * t * y1 +
            3 * u * t * t * y2 +
            t * t * t * c.y,
        });
      }
    }
    return polygon;
  });
}

export const CARD_PADDING = 48;
export const NAME_SIZE = 110;
const MARK_HEIGHT = 82;
/** How far the face drops below its baseline, as a share of its size. */
const DESCENT = 0.25;
/** The logo tile keeps the page tile's proportions: inset and corners. */
const TILE_SIZE = 128;
const TILE_INSET = 24;
const TILE_RADIUS = 33;
const LOGO_RADIUS = 12;

function boundsOf(polygons) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const contour of polygons)
    for (const point of contour) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  return { left, top, right, bottom };
}

const moved = (polygons, dx, dy) =>
  polygons.map((contour) =>
    contour.map((point) => ({ x: point.x + dx, y: point.y + dy })),
  );

function roundedSquare(left, top, size, radius) {
  const points = [];
  for (const [centerX, centerY, from] of [
    [left + size - radius, top + radius, -90],
    [left + size - radius, top + size - radius, 0],
    [left + radius, top + size - radius, 90],
    [left + radius, top + radius, 180],
  ])
    for (let step = 0; step <= 12; step++) {
      const angle = ((from + step * 7.5) * Math.PI) / 180;
      points.push({
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius,
      });
    }
  return points;
}

/** Reads the brand face and monogram once and returns the card painter. */
export function createCardPainter({ fontBytes, markSvg }) {
  const font = readFont(fontBytes);
  const mark = markPolygons(
    markGeometry(markSvg),
    MARK_HEIGHT,
    CARD_PADDING,
    CARD_PADDING,
  );

  function siteInk(name) {
    const text = font.outline(name, NAME_SIZE, 0, 0);
    const { right, bottom } = boundsOf(text);
    return moved(
      text,
      CARD_WIDTH - CARD_PADDING - right,
      CARD_HEIGHT - CARD_PADDING - bottom,
    );
  }

  function titleInk({ size, lineHeight, lines }) {
    // Every line starts on the padding by its ink, so a round first letter
    // and a straight one share the monogram's left edge. The last baseline
    // is fixed, so a title with a descender sits where the others do.
    return lines.flatMap((line, index) => {
      const text = font.outline(
        line,
        size,
        0,
        CARD_HEIGHT -
          CARD_PADDING -
          size * DESCENT -
          (lines.length - 1 - index) * lineHeight,
      );
      return moved(text, CARD_PADDING - boundsOf(text).left, 0);
    });
  }

  function paint(seed, ink, logo) {
    const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT, BLUE);
    for (const [index, polygon] of wavePolygons(seed).entries())
      fillPolygons(
        canvas,
        [polygon],
        WAVE_LAYERS[index].color,
        WAVE_LAYERS[index].alpha,
      );
    fillPolygons(canvas, [...mark, ...ink], WHITE);
    if (logo) {
      const left = CARD_WIDTH - CARD_PADDING - TILE_SIZE;
      fillPolygons(
        canvas,
        [roundedSquare(left, CARD_PADDING, TILE_SIZE, TILE_RADIUS)],
        WHITE,
      );
      drawImage(
        canvas,
        logo,
        left + TILE_INSET,
        CARD_PADDING + TILE_INSET,
        TILE_SIZE - TILE_INSET * 2,
        LOGO_RADIUS,
      );
    }
    return encodePng(canvas);
  }

  return {
    /** The card every page without its own shares. */
    site: ({ name }) => paint("site", siteInk(name)),
    /** A post or project card, or null when the face cannot set the title. */
    entry({ title, seed, logo }) {
      const fitted = fitTitle(font, title);
      return fitted && paint(seed, titleInk(fitted), logo);
    },
    /** The boxes the ink occupies, so tests can prove the padding. */
    siteBounds: ({ name }) => boundsOf([...mark, ...siteInk(name)]),
    titleBounds(title) {
      const fitted = fitTitle(font, title);
      return fitted && boundsOf(titleInk(fitted));
    },
  };
}
