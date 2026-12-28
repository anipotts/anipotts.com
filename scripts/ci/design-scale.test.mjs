#!/usr/bin/env node
// Every margin, padding, gap and corner uses a step of the design scale. The
// site's steps are in packages/brand/src/tokens.css, admin's are the Astryx
// theme's. docs/DESIGN.md says which step does which job.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PROPERTY =
  /(?<![\w-])((?:padding|margin)(?:-[a-z-]+)?|(?:row-|column-)?gap|border(?:-[a-z]+)*-radius)\s*:\s*([^;{}]+)(?=[;}])/g;
// A length of its own: rem, viewport units, or 4px and up. Smaller pixels are
// hairlines, and em belongs to the text it sits in.
const RAW =
  /(?<![\w.-])-?(?:\d*\.?\d+(?:rem|d?v[wh])|(?:[4-9]|\d{2,})(?:\.\d+)?px)\b/;

const blank = (text) => text.replace(/[^\n]/g, " ");

export function offScale(source, isAstro = false) {
  let css = source;
  if (isAstro) {
    let end = 0;
    css = "";
    for (const style of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      const start = style.index + style[0].indexOf(">") + 1;
      css += blank(source.slice(end, start)) + style[1];
      end = start + style[1].length;
    }
  }
  const lines = css.split("\n");
  const code = css.replace(/\/\*[\s\S]*?\*\//g, blank);
  const found = [];
  for (const match of code.matchAll(PROPERTY)) {
    const value = match[2]
      .replace(/env\([^()]*\)/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!RAW.test(value)) continue;
    const line = code.slice(0, match.index).split("\n").length;
    // The reason sits on the line above.
    if (/\/\* off-scale: \S/.test(lines[line - 2] ?? "")) continue;
    found.push(`${line}: ${match[1]}: ${value}`);
  }
  return found;
}

assert.deepEqual(offScale("a { padding: var(--s-2) 0; gap: 2px; }"), []);
assert.deepEqual(offScale("a { margin: 0.35em auto; }"), []);
assert.deepEqual(offScale("a {\n  gap: 0.45rem;\n}"), ["2: gap: 0.45rem"]);
assert.deepEqual(offScale("a { padding: var(--x, 12px) }").length, 1);
assert.deepEqual(offScale("a { margin-right: -12px; }").length, 1);
assert.deepEqual(offScale("a {\n/* off-scale: a reason */\ngap: 7px;\n}"), []);
assert.deepEqual(
  offScale("<p>gap: 9px;</p>\n<style>\na { gap: 9px; }\n</style>", true),
  ["3: gap: 9px"],
);

const SKIP = [
  /\.generated\.css$/,
  /\/dev-[^/]+\.css$/,
  // Draws admin's first screen before admin loads, so it copies admin's pixels.
  /\/admin-entry\//,
];
const files = execFileSync(
  "git",
  ["ls-files", "packages/site/src", "apps/www/src", "apps/admin/src"],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((file) => /\.(?:css|astro)$/.test(file))
  .filter((file) => !SKIP.some((skip) => skip.test(file)));
assert.ok(files.length > 40, "the design files were found");

const failures = files.flatMap((file) =>
  offScale(readFileSync(file, "utf8"), file.endsWith(".astro")).map(
    (failure) => `${file}:${failure}`,
  ),
);
assert.deepEqual(
  failures,
  [],
  "use a step of the scale, or say why not in an `/* off-scale: reason */` comment on the line above",
);
console.log(`design scale: ${files.length} files on the scale`);
