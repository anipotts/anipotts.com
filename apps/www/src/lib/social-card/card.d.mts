/** Types for the plain-Node card painter in card.mjs. */

export declare const CARD_WIDTH: number;
export declare const CARD_HEIGHT: number;
export declare const SAFE_LEFT: number;
export declare const SAFE_RIGHT: number;

export interface CardRequest {
  /** The site name, set as the card's byline. */
  name: string;
}

export declare function renderCard(request: CardRequest): Buffer;

export declare function cardInkBounds(request: CardRequest): {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
