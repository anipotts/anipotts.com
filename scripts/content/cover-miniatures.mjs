/**
 * Rebuild packages/site/src/lib/cover-miniatures.json: a tiny copy, and the
 * real size, of every cover on the public site. Pages draw the tiny copy
 * under a cover while it downloads. Run it after publishing new covers:
 *
 *   node scripts/content/cover-miniatures.mjs
 *
 * It reads public pages only. A cover with no entry waits on the plain card
 * color.
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const target = new URL("packages/site/src/lib/cover-miniatures.json", root);
const origin = "https://anipotts.com";

// Astro brings sharp; the repository adds no image library of its own.
const fromSite = createRequire(new URL("apps/www/package.json", root));
const sharp = createRequire(fromSite.resolve("astro/package.json"))("sharp");

async function read(path) {
  const response = await fetch(`${origin}${path}`);
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response;
}

const work = await (await read("/work")).text();
const details = [...work.matchAll(/href="(\/work\/[a-z0-9-]+)"/gu)].map(
  (match) => match[1],
);
const pages = [work];
for (const path of new Set(["/", ...details]))
  pages.push(await (await read(path)).text());
const sources = new Set(
  pages.flatMap((html) =>
    [
      ...html.matchAll(
        /src="(\/images\/editorial\/[a-f0-9]{64}\.(?:jpg|png|webp))"/gu,
      ),
    ].map((match) => match[1]),
  ),
);

// The bundled screenshots come from their full size files.
const screenshots = await readFile(
  new URL("packages/site/src/lib/responsive-image.ts", root),
  "utf8",
);
const bundled = [
  ...screenshots.matchAll(/"(\/images\/work\/[^"]+\.webp)":/gu),
].map((match) => match[1]);

const entries = {};
for (const src of [...bundled, ...sources].sort()) {
  const bytes = src.startsWith("/images/work/")
    ? await readFile(new URL(`apps/www/public${src}`, root))
    : Buffer.from(await (await read(src)).arrayBuffer());
  const image = sharp(bytes);
  const { width, height } = await image.metadata();
  // A miniature would show through a cover with see-through parts.
  if (!(await image.stats()).isOpaque) {
    entries[src] = { width, height };
    continue;
  }
  const tiny = await image
    .resize({ width: 20 })
    .flatten()
    .webp({ quality: 70, smartSubsample: true })
    .toBuffer();
  entries[src] = {
    width,
    height,
    miniature: `data:image/webp;base64,${tiny.toString("base64")}`,
  };
}
await writeFile(target, `${JSON.stringify(entries, null, 2)}\n`);
console.log(`${Object.keys(entries).length} covers: ${fileURLToPath(target)}`);
