import type { EntryCard } from "@anipotts/site/lib/social-card/routes";
import type { runtimeEnv } from "@anipotts/site/lib/runtime-env";
import { publicMediaId } from "../published-media";
import { decodePng, silhouette } from "./png.mjs";

const EDITORIAL = "/images/editorial/";
const BRAND_SVG = /^\/images\/brand\/([a-z0-9-]+)\.svg$/u;

/** Reads a project's logo for its card. The painter takes PNG only, so a
 * bundled SVG has a PNG copy in images/brand/card. A logo in another format,
 * or one that cannot be read, leaves the card with its title alone. */
export async function readCardLogo(
  logo: NonNullable<EntryCard["logo"]>,
  env: ReturnType<typeof runtimeEnv>,
  origin: URL,
) {
  if (!logo.src) return null;
  try {
    const id = logo.src.startsWith(EDITORIAL)
      ? logo.src.slice(EDITORIAL.length)
      : null;
    let bytes: ArrayBuffer | undefined;
    if (id !== null) {
      if (publicMediaId.test(id))
        bytes = await (await env.CONTENT_MEDIA?.get(id))?.arrayBuffer();
    } else {
      const path = logo.src.replace(BRAND_SVG, "/images/brand/card/$1.png");
      const asset = await env.ASSETS.fetch(new URL(path, origin).href);
      if (asset.ok) bytes = await asset.arrayBuffer();
    }
    const image = bytes && decodePng(new Uint8Array(bytes));
    if (!image) return null;
    return logo.dark ? silhouette(image) : image;
  } catch {
    return null;
  }
}
