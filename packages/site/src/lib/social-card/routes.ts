/** The card every page without its own shares, built by pages/social/site.png.ts. */
export const SITE_CARD_PATH = "/social/site.png";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

/** Raise this when the drawing of post and project cards changes. */
const ENTRY_CARD_DESIGN = 1;

export type EntryCard = {
  kind: "work" | "writing";
  slug: string;
  title: string;
  logo?: { src?: string; dark: boolean };
};

/** The card a post or project shares, painted by pages/social/[kind]/[slug].png.ts.
 * Apps that unfurl links keep an image for as long as its address stays the
 * same, so the address changes with everything the card shows. */
export function entryCardPath({ kind, slug, title, logo }: EntryCard): string {
  let hash = 2166136261;
  for (const character of JSON.stringify([
    ENTRY_CARD_DESIGN,
    title,
    logo?.src ?? null,
    Boolean(logo?.dark),
  ]))
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `/social/${kind}/${slug}.png?v=${(hash >>> 0).toString(36)}`;
}
