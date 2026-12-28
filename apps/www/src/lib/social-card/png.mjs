/** A PNG reader for the project logos a social card shows.
 *
 * It reads 8-bit, non-interlaced files, which is what the bundled logos and
 * uploads are. Anything else returns null and the card goes without a logo.
 */

import { inflateSync } from "node:zlib";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Samples per pixel by PNG colour type. */
const SAMPLES = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Larger than any logo needs, and small enough to decode in a request. */
const MAX_PIXELS = 1600 * 1600;
/** The Workers runtime grows its output in blocks and refuses some files that
 * end just under an exact limit, so the limit leaves room for a block. */
const INFLATE_SLACK = 65536;

function paeth(left, above, corner) {
  const estimate = left + above - corner;
  const byLeft = Math.abs(estimate - left);
  const byAbove = Math.abs(estimate - above);
  const byCorner = Math.abs(estimate - corner);
  if (byLeft <= byAbove && byLeft <= byCorner) return left;
  return byAbove <= byCorner ? above : corner;
}

function unfilter(raw, stride, height, step) {
  const out = new Uint8Array(stride * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (stride + 1)];
    const from = row * (stride + 1) + 1;
    const to = row * stride;
    for (let index = 0; index < stride; index++) {
      const left = index >= step ? out[to + index - step] : 0;
      const above = row ? out[to - stride + index] : 0;
      const corner = row && index >= step ? out[to - stride + index - step] : 0;
      const add =
        filter === 1
          ? left
          : filter === 2
            ? above
            : filter === 3
              ? (left + above) >> 1
              : filter === 4
                ? paeth(left, above, corner)
                : 0;
      out[to + index] = raw[from + index] + add;
    }
  }
  return out;
}

/** Decodes to RGBA, or null for a file this reader does not take. */
export function decodePng(bytes) {
  try {
    if (SIGNATURE.some((value, index) => bytes[index] !== value)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let header;
    let palette;
    let transparency;
    const data = [];
    for (let at = 8; at + 8 <= bytes.length;) {
      const length = view.getUint32(at);
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      const body = bytes.subarray(at + 8, at + 8 + length);
      if (type === "IHDR")
        header = {
          width: view.getUint32(at + 8),
          height: view.getUint32(at + 12),
          depth: body[8],
          color: body[9],
          interlace: body[12],
        };
      else if (type === "PLTE") palette = body;
      else if (type === "tRNS") transparency = body;
      else if (type === "IDAT") data.push(body);
      else if (type === "IEND") break;
      at += 12 + length;
    }
    const samples = header && SAMPLES[header.color];
    if (!samples || header.depth !== 8 || header.interlace) return null;
    const { width, height, color } = header;
    if (!width || !height || width * height > MAX_PIXELS) return null;
    if (color === 3 && !palette) return null;
    const stride = width * samples;
    const size = (stride + 1) * height;
    const raw = inflateSync(Buffer.concat(data), {
      maxOutputLength: size + INFLATE_SLACK,
    });
    if (raw.length !== size) return null;
    const source = unfilter(raw, stride, height, samples);
    const pixels = new Uint8Array(width * height * 4);
    for (let index = 0; index < width * height; index++) {
      const from = index * samples;
      const to = index * 4;
      if (color === 3) {
        const entry = source[from];
        pixels.set(palette.subarray(entry * 3, entry * 3 + 3), to);
        pixels[to + 3] = transparency?.[entry] ?? 255;
        continue;
      }
      const gray = color === 0 || color === 4;
      for (let channel = 0; channel < 3; channel++)
        pixels[to + channel] = source[from + (gray ? 0 : channel)];
      pixels[to + 3] = samples % 2 ? 255 : source[from + samples - 1];
    }
    return { width, height, pixels };
  } catch {
    return null;
  }
}

/** The page paints light and adaptive logos as a black silhouette on their
 * white tile, so the card does too. */
export function silhouette(image) {
  const pixels = image.pixels.slice();
  for (let at = 0; at < pixels.length; at += 4) pixels.fill(0, at, at + 3);
  return { ...image, pixels };
}
