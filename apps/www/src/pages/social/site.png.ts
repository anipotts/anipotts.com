import type { APIRoute } from "astro";
import { siteConfig } from "@anipotts/content/public";
// The painter is plain Node: it reads the display face and the monogram from
// the brand packet and rasterises the card itself, so the build needs no
// browser and no image dependency.
import { renderCard } from "../../lib/social-card/card.mjs";

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(new Uint8Array(renderCard({ name: siteConfig.displayName })), {
    headers: { "content-type": "image/png" },
  });
