import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

// Only the public build can point to these assets. Admin previews still carry
// the drawings inline, without depending on a particular public deployment.
export function coverFiles() {
  const dir = new URL("../../packages/site/src/loops/", import.meta.url);
  const files = new Map();
  const urls = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".svg")) continue;
    const svg = readFileSync(new URL(file, dir), "utf8");
    if (Buffer.byteLength(svg) < 2048) continue;

    // WebKit doesn't reliably apply :target inside an SVG image. Give it a
    // separate still file, with both versions sharing a content fingerprint.
    const paused = svg.replace(
      "@media(prefers-reduced-motion:reduce)",
      "@media(min-width:0)",
    );
    if (paused === svg)
      throw new Error(`Missing reduced motion rule in ${file}`);
    const hash = createHash("sha256")
      .update(svg)
      .update(paused)
      .digest("hex")
      .slice(0, 16);
    const name = file.slice(0, -4);
    const path = `_astro/${name}.${hash}`;
    files.set(`${path}.svg`, svg);
    files.set(`${path}.still.svg`, paused);
    urls[name] = `/${path}.svg`;
  }

  return {
    name: "anipotts:cover-files",
    apply: /** @type {const} */ ("build"),
    config: () => ({ define: { __COVER_FILES__: JSON.stringify(urls) } }),
    buildStart() {
      if (this.environment.name !== "client") return;
      for (const [fileName, source] of files)
        this.emitFile({ type: "asset", fileName, source });
    },
  };
}
