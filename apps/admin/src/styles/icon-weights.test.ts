// @vitest-environment node
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { regularOnly } from "../../../../scripts/admin/icon-weights.mjs";

const src = fileURLToPath(new URL("..", import.meta.url));

// A build ships only the regular drawing of each icon, so an icon asked for in
// another weight would draw nothing in production.
it("draws every Phosphor icon at regular weight", () => {
  const wrong: string[] = [];
  for (const file of globSync("**/*.tsx", { cwd: src })) {
    const text = readFileSync(join(src, file), "utf8");
    if (!text.includes("@phosphor-icons/react")) continue;
    for (const [tag] of text.matchAll(/<\w*(?:Icon|Glyph)\b[^<>]*>/g))
      if (/\bweight=(?!"regular")/.test(tag)) wrong.push(`${file}: ${tag}`);
    if (/\bIconContext\b/.test(text)) wrong.push(`${file}: IconContext`);
  }
  expect(wrong).toEqual([]);
});

it("finds the regular drawing in every icon file", () => {
  const defs = join(
    dirname(createRequire(import.meta.url).resolve("@phosphor-icons/react")),
    "defs",
  );
  const files = globSync("*.es.js", { cwd: defs });
  expect(files.length).toBeGreaterThan(1000);
  const failed = files.filter((file) => {
    const regular = regularOnly(readFileSync(join(defs, file), "utf8"));
    return !regular || /"(?:bold|duotone|fill|light|thin)",/.test(regular);
  });
  expect(failed).toEqual([]);
});
