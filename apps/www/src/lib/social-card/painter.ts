import fontData from "@anipotts/brand/ap-structural/fonts/APStructuralDisplayBlack-v0.2.0-candidate.1.ttf?inline";
import markSvg from "@anipotts/brand/ap-structural/marks/ap-mark-on-dark.svg?raw";
import { createCardPainter } from "./card.mjs";

let painter: ReturnType<typeof createCardPainter> | undefined;
/** The painter with its face and monogram bundled, so it runs in the Worker
 * as well as in the build. Parsed on first use, then kept by the isolate. */
export const cardPainter = () =>
  (painter ??= createCardPainter({
    fontBytes: Uint8Array.from(atob(fontData.split(",")[1]!), (character) =>
      character.charCodeAt(0),
    ),
    markSvg,
  }));
