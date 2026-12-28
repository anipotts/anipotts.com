/** Types for the dependency-free card painter in card.mjs. */

export declare const CARD_WIDTH: number;
export declare const CARD_HEIGHT: number;
export declare const CARD_PADDING: number;
export declare const NAME_SIZE: number;

/** Decoded RGBA pixels, as png.mjs returns them. */
export interface CardImage {
  width: number;
  height: number;
  pixels: Uint8Array;
}
export interface CardBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface CardPainter {
  site(request: { name: string }): Buffer;
  entry(request: {
    title: string;
    /** Chooses the waves, the same way the page's header does. */
    seed: string;
    logo?: CardImage | null;
  }): Buffer | null;
  siteBounds(request: { name: string }): CardBounds;
  titleBounds(title: string): CardBounds | null;
}

export declare function createCardPainter(assets: {
  fontBytes: Uint8Array;
  markSvg: string;
}): CardPainter;
