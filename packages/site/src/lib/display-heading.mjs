import fontData from "@anipotts/brand/ap-structural/fonts/APStructuralDisplayBlack-v0.2.0-candidate.1.ttf?inline";
import { readFont } from "./social-card/truetype.mjs";

// Decode the immutable face once per worker, only when a heading needs it.
// The text itself comes from the current publication or private preview.
let font;
export function displayHeading(text) {
  font ??= readFont(
    Uint8Array.from(atob(fontData.split(",")[1]), (c) => c.charCodeAt(0)),
  );
  const ink = font.svgOutline(text);
  if (!ink) return null;
  const scale = 100 / font.unitsPerEm;
  return {
    path: ink.path,
    viewBox: `${ink.left} ${ink.top} ${ink.width} ${ink.height}`,
    width: ink.width * scale,
    height: ink.height * scale,
  };
}
