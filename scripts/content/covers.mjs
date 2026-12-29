/**
 * Rebuild packages/site/src/lib/covers.json: the main color and real size of
 * every cover on the public site. Pages fill a cover's frame with its color
 * while it downloads. Run it after publishing new covers:
 *
 *   node scripts/content/covers.mjs
 *
 * A cover with a looping drawing in packages/site/src/loops needs no entry.
 * It reads public pages only. A cover with no entry waits on the plain card
 * color.
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const target = new URL("packages/site/src/lib/covers.json", root);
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

/** The color most of the picture is, averaged over the pixels close to it. */
async function mainColor(image) {
  const { data } = await image
    .clone()
    .resize({ width: 64, kernel: "nearest" })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const groups = new Map();
  for (let i = 0; i < data.length; i += 3) {
    const pixel = [data[i], data[i + 1], data[i + 2]];
    const key = pixel.map((value) => value >> 4).join();
    groups.set(key, [...(groups.get(key) ?? []), pixel]);
  }
  const main = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  return `#${[0, 1, 2]
    .map((channel) =>
      Math.round(
        main.reduce((sum, pixel) => sum + pixel[channel], 0) / main.length,
      )
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const loops = JSON.parse(
  await readFile(new URL("packages/site/src/loops/loops.json", root), "utf8"),
);
const entries = {};
for (const src of [...bundled, ...sources].sort()) {
  if (src in loops) continue;
  const bytes = src.startsWith("/images/work/")
    ? await readFile(new URL(`apps/www/public${src}`, root))
    : Buffer.from(await (await read(src)).arrayBuffer());
  const image = sharp(bytes);
  const { width, height } = await image.metadata();
  entries[src] = { width, height, color: await mainColor(image) };
}
await writeFile(target, `${JSON.stringify(entries, null, 2)}\n`);
console.log(`${Object.keys(entries).length} covers: ${fileURLToPath(target)}`);
