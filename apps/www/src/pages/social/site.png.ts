import type { APIRoute } from "astro";
import { siteConfig } from "@anipotts/content/public";
import { cardPainter } from "../../lib/social-card/painter";

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(
    new Uint8Array(cardPainter().site({ name: siteConfig.displayName })),
    { headers: { "content-type": "image/png" } },
  );
